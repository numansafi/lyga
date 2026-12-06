import { after, NextResponse } from 'next/server';
import { isAuthWorkspaceMatch, mapStoreError, withWorkspaceSession } from '@/lib/mvp/api-context';
import { getWorkspaceState } from '@/lib/mvp/workspace-store';
import { getAppWorkspaceUrl, getStripeClient } from '@/lib/stripe';

export async function POST(req: Request) {
  return withWorkspaceSession(
    'billing portal POST',
    'Unable to open billing portal.',
    async ({ session, auth }) => {
      const stripe = getStripeClient();
      if (!stripe) {
        return NextResponse.json(
          { error: 'Stripe billing is not configured yet.' },
          { status: 503 }
        );
      }

      const state = await getWorkspaceState(session.workspaceId, session.deviceId, after);
      if (!state || !isAuthWorkspaceMatch(state.workspace.user_id, auth)) {
        return mapStoreError('unauthorized');
      }

      const customerId = state.workspace.stripe_customer_id;
      if (!customerId) {
        return NextResponse.json(
          { error: 'No active Stripe customer found for this workspace.' },
          { status: 400 }
        );
      }

      const portal = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: getAppWorkspaceUrl(req),
      });

      return NextResponse.json({ url: portal.url });
    }
  );
}
