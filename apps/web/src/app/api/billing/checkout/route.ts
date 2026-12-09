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

    let customerId = workspace.stripe_customer_id ?? undefined;
    if (!customerId) {
      const customer = await stripe.customers.create(
        {
          metadata: {
            workspaceId: workspace.id,
            ...(workspace.user_id ? { userId: workspace.user_id } : {}),
          },
        },
        { idempotencyKey: `cus_${workspace.id}` }
      );
      customerId = customer.id;
      await setWorkspacePlan(workspace.id, {
        plan: workspace.plan ?? 'free',
        stripeCustomerId: customerId,
      });
    }

    const workspaceUrl = getAppWorkspaceUrl(req);
    const checkout = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      line_items: [{ price: priceId, quantity: 1 }],
      allow_promotion_codes: true,
      success_url: `${workspaceUrl}?billing=success`,
      cancel_url: `${workspaceUrl}?billing=cancelled`,
      metadata: {
        workspaceId: workspace.id,
        interval,
        currency,
      },
      subscription_data: {
        metadata: {
          workspaceId: workspace.id,
          interval,
          currency,
        },
      },
    });

    if (!checkout.url) {
      return privateJson(
        { error: 'Stripe did not return a checkout URL.' },
        500
      );
    }

    return privateJson({ url: checkout.url });
  } catch (err) {
    console.error('[billing checkout POST]', err);
    return privateJson({ error: 'Unable to start checkout.' }, 500);
  }
}
