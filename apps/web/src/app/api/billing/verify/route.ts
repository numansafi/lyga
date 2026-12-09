import { after } from 'next/server';
import type Stripe from 'stripe';
import {
  isAuthWorkspaceMatch,
  mapStoreError,
  privateJson,
  withWorkspaceSession,
} from '@/lib/mvp/api-context';
import { getWorkspaceState, setWorkspacePlan } from '@/lib/mvp/workspace-store';
import { getStripeClient } from '@/lib/stripe';

export async function POST(req: Request) {
  return withWorkspaceSession(
    'billing verify POST',
    'Unable to verify checkout session.',
    async ({ session, auth }) => {
      const stripe = getStripeClient();
      if (!stripe) {
        return privateJson({ error: 'Stripe billing is not configured yet.' }, 503);
      }

      const state = await getWorkspaceState(session.workspaceId, session.deviceId, after);
      if (!state || !isAuthWorkspaceMatch(state.workspace.user_id, auth)) {
        return mapStoreError('unauthorized');
      }

      if (state.workspace.plan === 'pro') {
        return privateJson({ plan: 'pro', activated: true });
      }

      const body = (await req.json().catch(() => null)) as { sessionId?: unknown } | null;
      const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : '';
      if (!sessionId.startsWith('cs_')) {
        return privateJson({ error: 'Invalid checkout session ID.' }, 400);
      }

      const checkoutSession = await stripe.checkout.sessions.retrieve(sessionId, {
        expand: ['subscription'],
      });

      const customerId =
        typeof checkoutSession.customer === 'string'
          ? checkoutSession.customer
          : checkoutSession.customer?.id ?? null;

      const belongsToWorkspace =
        checkoutSession.client_reference_id === state.workspace.id ||
        checkoutSession.metadata?.workspaceId === state.workspace.id ||
        (Boolean(state.workspace.stripe_customer_id) &&
          customerId === state.workspace.stripe_customer_id);

      if (!belongsToWorkspace) {
        return privateJson({ error: 'Checkout session does not match workspace.' }, 403);
      }

      const paidOrFree =
        checkoutSession.payment_status === 'paid' ||
        checkoutSession.payment_status === 'no_payment_required';

      if (checkoutSession.mode !== 'subscription' || !paidOrFree) {
        return privateJson({ plan: state.workspace.plan ?? 'free', activated: false });
      }

      const subObj =
        typeof checkoutSession.subscription === 'object' && checkoutSession.subscription !== null
          ? (checkoutSession.subscription as Stripe.Subscription)
          : null;
      const subscriptionId =
        typeof checkoutSession.subscription === 'string'
          ? checkoutSession.subscription
          : subObj?.id ?? null;

      await setWorkspacePlan(state.workspace.id, {
        plan: 'pro',
        stripeCustomerId: customerId,
        stripeSubscriptionId: subscriptionId,
        subscriptionStatus: subObj?.status ?? 'active',
      });

      return privateJson({ plan: 'pro', activated: true });
    }
  );
}
