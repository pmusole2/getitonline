import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import {
  createControls,
  createHarness,
  findNodes,
  textOf,
  withFallback,
} from '../../../../../tests/support/componentHarness';

const src = fileURLToPath(new URL('../../', import.meta.url));

test('mobile deletion requires a fresh clear response for the same session and account', async () => {
  for (const outcome of ['blocked', 'android', 'error', 'switch', 'session', 'clear']) {
    const blocked = outcome === 'blocked' || outcome === 'android';
    const announcements: string[] = [];
    const calls: string[] = [];
    const clerk = {
      session: { id: 's', getToken: async () => 'fixture' },
      user: {
        id: 'a',
        externalAccounts: [],
        delete: async () => {
          calls.push('delete');
        },
      },
    };
    const harness = createHarness({
      controls: createControls(),
      files: {
        [resolve(src, 'context/AuthProvider.tsx')]: {
          useAppAuth: () => ({ user: { clerkId: 'a' }, isSignedIn: true }),
        },
        [resolve(src, 'context/ThemeProvider.tsx')]: { useAppTheme: () => ({}) },
        [resolve(src, 'components/ui/Header.tsx')]: withFallback({}),
        [resolve(src, 'services/aiConsent.ts')]: {
          revokeAIConsent: async () => {
            calls.push('cleanup');
          },
        },
      },
      packages: {
        'react-native': withFallback({
          Platform: { OS: outcome === 'android' ? 'android' : 'ios' },
          AccessibilityInfo: { announceForAccessibility: (message: string) => announcements.push(message) },
        }),
        '@clerk/clerk-expo': {
          useClerk: () => clerk,
          useUser: () => clerk,
          useAuth: () => ({
            signOut: async () => {
              calls.push('out');
            },
          }),
        },
        'convex/browser': {
          ConvexHttpClient: class {
            setAuth() {}
            async query() {
              calls.push('read');
              if (outcome === 'error') throw Error('missing query');
              if (outcome === 'switch') clerk.user.id = 'b';
              if (outcome === 'session') clerk.session.id = 'new';
              return { walletMoney: false, paymentInProgress: blocked, openOrders: false };
            }
          },
        },
      },
    });
    const screen = harness.load(resolve(src, 'screens/profile/SettingsScreen.tsx')).default;
    const render = () => harness.render(screen, { navigation: {} }).tree;
    const buttons = () => findNodes(render(), (node) => textOf(node.children) === 'Delete' && !!node.props.onPress);
    (buttons()[0].props.onPress as () => void)();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls, outcome === 'clear' ? ['read', 'delete', 'cleanup', 'out'] : ['read']);
    assert.deepEqual(
      announcements,
      outcome === 'blocked' ? ["You can't delete your account yet. A payment or withdrawal is still in progress."] : [],
    );
    if (blocked) {
      const links = findNodes(render(), (n) => n.props.accessibilityRole === 'link' && !!n.props.onPress);
      assert.ok(links.some((n) => n.props.accessibilityLabel === 'Contact support'));
      assert.match(textOf(render()), /A payment or withdrawal is still in progress/);
      assert.equal(buttons().length, 0);
    } else if (outcome === 'error') assert.match(textOf(render()), /Unable to delete/);
    else if (outcome !== 'clear') assert.match(textOf(render()), /Sign in again/);
  }
});
