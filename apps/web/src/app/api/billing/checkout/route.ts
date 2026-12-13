import { cookies } from 'next/headers';
import { after } from 'next/server';
import { isAuthWorkspaceMatch, mapStoreError, privateJson } from '@/lib/mvp/api-context';
import { AUTH_COOKIE_NAME, decodeAuthToken } from '@/lib/mvp/auth';
import { decodeSessionToken, SESSION_COOKIE_NAME } from '@/lib/mvp/session';
import {
  getWorkspaceOwnerUserId,
  getWorkspaceState,
  resolveOrAttachUserWorkspace,
  setWorkspacePlan,
} from '@/lib/mvp/workspace-store';
import {
  parseCurrency,
  type SupportedCurrency,
} from '@/lib/pricingplan';
import {
  getAppWorkspaceUrl,
  getStripeClient,
  getStripePriceId,
  type BillingInterval,
} from '@/lib/stripe';

export async function POST(req: Request) {
  try {
    const cookieStore = await cookies();
    const session = decodeSessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
    const auth = decodeAuthToken(cookieStore.get(AUTH_COOKIE_NAME)?.value);
    if (!session && !auth) {
      return privateJson({ error: 'Unauthorized.' }, 401);
    }

    if (session && auth) {
      const ownerUserId = await getWorkspaceOwnerUserId(session.workspaceId);
      if (ownerUserId !== undefined && !isAuthWorkspaceMatch(ownerUserId, auth)) {
        return privateJson(
          { error: 'Session does not match signed-in account.', code: 'session_mismatch' },
          401
        );
      }
    }

    const stripe = getStripeClient();
    if (!stripe) {
      return privateJson(
        { error: 'Stripe billing is not configured yet.' },
        503
      );
    }

    const body = (await req.json().catch(() => null)) as {
      interval?: unknown;
      currency?: unknown;
    } | null;
    const interval: BillingInterval =
      body?.interval === 'monthly' ? 'monthly' : 'yearly';
    const currency: SupportedCurrency = parseCurrency(body?.currency);

    const priceId = getStripePriceId(interval, currency);
    if (!priceId) {
      return privateJson(
        { error: `Missing Stripe price ID for ${interval} (${currency.toUpperCase()}) billing.` },
        503
      );
    }

    let workspace = null;
    if (session) {
      const state = await getWorkspaceState(session.workspaceId, session.deviceId, after);
      if (!state || !isAuthWorkspaceMatch(state.workspace.user_id, auth)) {
        return mapStoreError('unauthorized');
      }
      workspace = state.workspace;
    } else if (auth) {
      const attached = await resolveOrAttachUserWorkspace(auth.userId, 'Web');
      workspace = attached.workspace;
    }

    if (!workspace) {
      return mapStoreError('unauthorized');
    }

    if (workspace.plan === 'pro' && workspace.stripe_customer_id) {
      const portal = await stripe.billingPortal.sessions.create({
        customer: workspace.stripe_customer_id,
        return_url: getAppWorkspaceUrl(req),
      });
      return privateJson({ url: portal.url });
    }

    const createAndSaveCustomer = async (useIdempotency: boolean) => {
      const customer = await stripe.customers.create(
        {
          ...(auth?.email ? { email: auth.email } : {}),
          metadata: {
            workspaceId: workspace.id,
            ...(workspace.user_id ? { userId: workspace.user_id } : {}),
          },
        },
        useIdempotency ? { idempotencyKey: `cus_${workspace.id}` } : undefined
      );
      await setWorkspacePlan(workspace.id, {
        plan: workspace.plan ?? 'free',
        stripeCustomerId: customer.id,
      });
      return customer.id;
    };

    let customerId = workspace.stripe_customer_id ?? undefined;
    if (!customerId) {
      customerId = await createAndSaveCustomer(true);
    }

    const workspaceUrl = getAppWorkspaceUrl(req);
    const createSession = (cid: string) =>
      stripe.checkout.sessions.create({
        mode: 'subscription',
        customer: cid,
        client_reference_id: workspace.id,
        customer_update: {
          name: 'auto',
          address: 'auto',
        },
        line_items: [{ price: priceId, quantity: 1 }],
        allow_promotion_codes: true,
        success_url: `${workspaceUrl}?billing=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${workspaceUrl}?billing=cancelled`,
        metadata: {
          workspaceId: workspace.id,
          ...(workspace.user_id ? { userId: workspace.user_id } : {}),
          interval,
          currency,
        },
        subscription_data: {
          metadata: {
            workspaceId: workspace.id,
            ...(workspace.user_id ? { userId: workspace.user_id } : {}),
            interval,
            currency,
          },
        },
      });

    let checkout;
    try {
      checkout = await createSession(customerId);
    } catch (sessionErr) {
      const stripeErr = sessionErr as { code?: string; param?: string };
      if (stripeErr?.code === 'resource_missing' && stripeErr?.param === 'customer') {
        customerId = await createAndSaveCustomer(false);
        checkout = await createSession(customerId);
      } else {
        throw sessionErr;
      }
    }

    if (!checkout.url) {
      return privateJson(
        { error: 'Stripe did not return a checkout URL.' },
        500
      );
    }

    return privateJson({ url: checkout.url });
  } catch (err) {
    const stripeErr = err as { type?: string; code?: string; param?: string; message?: string };
    console.error('[billing checkout POST]', {
      type: stripeErr?.type,
      code: stripeErr?.code,
      param: stripeErr?.param,
      message: stripeErr?.message,
    });
    const detail = stripeErr?.code
      ? `Unable to start checkout (${stripeErr.code}${stripeErr.param ? `: ${stripeErr.param}` : ''}).`
      : 'Unable to start checkout.';
    return privateJson({ error: detail }, 500);
  }
}
