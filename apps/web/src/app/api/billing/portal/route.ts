import { after } from 'next/server';
import {
  isAuthWorkspaceMatch,
  mapStoreError,
  privateJson,
  withWorkspaceSession,
} from '@/lib/mvp/api-context';
import { getWorkspaceState, setWorkspacePlan } from '@/lib/mvp/workspace-store';
import { getAppWorkspaceUrl, getStripeClient } from '@/lib/stripe';

export async function POST(req: Request) {
  return withWorkspaceSession(
    'billing portal POST',
    'Unable to open billing portal.',
    async ({ session, auth }) => {
      const stripe = getStripeClient();
      if (!stripe) {
        return privateJson(
          { error: 'Stripe billing is not configured yet.' },
          503
        );
      }

      const state = await getWorkspaceState(session.workspaceId, session.deviceId, after);
      if (!state || !isAuthWorkspaceMatch(state.workspace.user_id, auth)) {
        return mapStoreError('unauthorized');
      }

      const customerId = state.workspace.stripe_customer_id;
      if (!customerId) {
        return privateJson(
          { error: 'No active Stripe customer found for this workspace.' },
          400
        );
      }

      try {
        const portal = await stripe.billingPortal.sessions.create({
          customer: customerId,
          return_url: getAppWorkspaceUrl(req),
        });
        return privateJson({ url: portal.url });
      } catch (err) {
        const stripeErr = err as { code?: string; param?: string };
        if (stripeErr?.code === 'resource_missing' && stripeErr?.param === 'customer') {
          await setWorkspacePlan(state.workspace.id, {
            plan: state.workspace.plan ?? 'free',
            stripeCustomerId: null,
          });
          return privateJson(
            { error: 'Billing customer record was reset. Please start checkout again.' },
            400
          );
        }
        throw err;
      }
    }
  );
}
