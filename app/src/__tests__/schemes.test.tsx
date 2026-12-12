import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import DocumentScreen from '@/app/members/[memberId]/documents/[kind]';
import EligibilityScreen from '@/app/members/[memberId]/eligibility';
import FactsScreen from '@/app/members/[memberId]/facts';
import PlanScreen from '@/app/members/[memberId]/plan';
import SchemesHubScreen from '@/app/members/[memberId]/schemes';
import { AuthProvider, useAuth } from '@/auth/auth-context';
import { ToastProvider } from '@/components/toast';
import { findingLabel } from '@/data/schemes-copy';
import type { Finding } from '@/data/schemes-api';
import i18n from '@/i18n';
import en from '@/i18n/locales/en.json';
import hi from '@/i18n/locales/hi.json';
import mr from '@/i18n/locales/mr.json';
import { installFakeApi } from '@/test-utils/fake-api';
import { resetTokenStore } from '@/test-utils/memory-token-store';

jest.mock('@/auth/token-store', () => jest.requireActual('@/test-utils/memory-token-store'));
jest.mock('@expo/vector-icons/Feather', () => () => null);

type Picked = { canceled: boolean; assets: { uri: string; fileName: string; mimeType: string }[] };
const mockCamera = jest.fn<() => Promise<Picked>>();
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: () => Promise.resolve({ granted: true }),
  launchCameraAsync: () => mockCamera(),
  launchImageLibraryAsync: () => mockCamera(),
}));
jest.mock('@/data/prepare-page', () => ({
  preparePage: (_asset: unknown, _number: number, page: unknown) => Promise.resolve(page),
}));

function TestLayout() {
  return (
    <AuthProvider>
      <ToastProvider>
        <Navigator />
      </ToastProvider>
    </AuthProvider>
  );
}
function Navigator() {
  const { state } = useAuth();
  return state.status === 'loading' ? null : <Stack screenOptions={{ headerShown: false }} />;
}

const routes = {
  _layout: TestLayout,
  'members/[memberId]/schemes': SchemesHubScreen,
  'members/[memberId]/facts': FactsScreen,
  'members/[memberId]/documents/[kind]': DocumentScreen,
  'members/[memberId]/eligibility': EligibilityScreen,
  'members/[memberId]/plan': PlanScreen,
};

const PICKED: Picked = {
  canceled: false,
  assets: [{ uri: 'file:///page-1.jpg', fileName: 'page-1.jpg', mimeType: 'image/jpeg' }],
};

let server: ReturnType<typeof installFakeApi>;
const memberId = () => server.members[0].id;

beforeEach(async () => {
  await i18n.changeLanguage('en');
  server = installFakeApi();
  server.stackOptimizer = true;
  // Papa is 76 on any date this suite runs.
  server.members[0].date_of_birth = '1950-01-01';
  server.users.set('+919876543210', { id: 'u1', phone: '+919876543210', name: 'Rohan Sharma' });
  server.sessions.set('saved-token', '+919876543210');
  resetTokenStore('saved-token');
  mockCamera.mockReset();
  mockCamera.mockResolvedValue(PICKED);
});

afterAll(() => i18n.changeLanguage('en'));

/** Opens a document screen, takes one photo and has it read. */
async function readDocument(kind: string) {
  const view = renderRouter(routes, { initialUrl: `/members/${memberId()}/documents/${kind}` });
  fireEvent.press(await screen.findByText('Add pages'));
  fireEvent.press(await screen.findByText('Take a photo'));
  // Found outside `act`, which would hold back the render that adds the button.
  const read = await screen.findByText('Read it');
  await act(async () => fireEvent.press(read));
  return view;
}

describe('the hub', () => {
  it('shows what is known, and says Aadhaar is not read', async () => {
    renderRouter(routes, { initialUrl: `/members/${memberId()}/schemes` });

    expect(await screen.findByText(/1 Jan 1950/)).toBeTruthy();
    expect(screen.getByText('Ration card')).toBeTruthy();
    expect(screen.getByText('ESIC card')).toBeTruthy();
    expect(screen.getByText('Health insurance policy')).toBeTruthy();
    expect(screen.getByText(/We don't read Aadhaar/)).toBeTruthy();
    expect(screen.queryByText(/Aadhaar card/)).toBeNull();
  });

  it('saves the state when it is chosen, keeping what else is known', async () => {
    server.facts[memberId()] = { ration_card_type: 'orange' };
    renderRouter(routes, { initialUrl: `/members/${memberId()}/schemes` });
    const chip = await screen.findByText('Maharashtra');
    await act(async () => fireEvent.press(chip));

    await waitFor(() => expect(server.lastFactsSaved).not.toBeNull());
    expect(server.lastFactsSaved).toMatchObject({ state: 'MH', ration_card_type: 'orange' });
  });

  it('marks a document as added once its facts are saved', async () => {
    server.facts[memberId()] = { state: 'MH', ration_card_type: 'orange' };
    renderRouter(routes, { initialUrl: `/members/${memberId()}/schemes` });
    expect(await screen.findByText('Added: Orange')).toBeTruthy();
  });
});

describe('reading a document', () => {
  it('shows what was found and saves nothing until the family says yes', async () => {
    await readDocument('ration_card');

    expect(await screen.findByText('Is this right?')).toBeTruthy();
    expect(screen.getByText('Printed on the card: Orange')).toBeTruthy();
    expect(screen.getByText("We didn't read or save any card or policy number.")).toBeTruthy();
    expect(server.calls).toContain('POST /members/m-papa/documents/read');
    expect(server.calls).not.toContain('PUT /members/m-papa/facts');
    expect(server.facts[memberId()]).toBeUndefined();
  });

  it('saves the ration card the family confirmed, keeping the other facts', async () => {
    server.facts[memberId()] = { state: 'MH', esic_status: 'none' };
    await readDocument('ration_card');
    // The reader said orange; the family says it is yellow.
    fireEvent.press(await screen.findByText('Yellow'));
    await act(async () => fireEvent.press(screen.getByText('Yes, save this')));

    await waitFor(() => expect(server.lastFactsSaved).not.toBeNull());
    expect(server.facts[memberId()]).toEqual({ state: 'MH', esic_status: 'none', ration_card_type: 'yellow' });
  });

  it('will not save a ration card the reader could not tell, until one is chosen', async () => {
    server.documents.ration_card = {
      seen: 'ration_card',
      title: 'Ration Card',
      policy: null,
      ration_card: { card_type: 'unknown', card_text: '', state: '' },
      esic_card: null,
    };
    await readDocument('ration_card');

    expect(await screen.findByText('Choose one to continue.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Yes, save this' })).toBeDisabled();
  });

  it('saves an ESIC role', async () => {
    await readDocument('esic_card');
    expect(await screen.findByText('ESIC membership')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByText('Yes, save this')));

    await waitFor(() => expect(server.facts[memberId()]).toEqual({ esic_status: 'insured_person' }));
  });

  it('saves a policy as a cover from a document, with the terms the family confirmed', async () => {
    await readDocument('policy');
    expect(await screen.findByText('₹5,00,000')).toBeTruthy();
    expect(screen.getByText('As printed: 1% of sum insured per day')).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText('Co-pay in percent'), '20');
    await act(async () => fireEvent.press(screen.getByText('Yes, save this')));

    await waitFor(() => expect(server.covers).toHaveLength(1));
    expect(server.covers[0]).toMatchObject({
      kind: 'group_policy',
      provider: 'Sample Insurance Co.',
      room_rent_capped: true,
      copay_percent: 20,
      source: 'document',
    });
  });

  it('refuses a co-pay over 100 before saving', async () => {
    await readDocument('policy');
    fireEvent.changeText(await screen.findByLabelText('Co-pay in percent'), '150');
    await act(async () => fireEvent.press(screen.getByText('Yes, save this')));

    expect(await screen.findByText('Enter a number from 0 to 100.')).toBeTruthy();
    expect(server.covers).toHaveLength(0);
  });

  it('says what it looks like when it is another document, and keeps the pages', async () => {
    server.failUpload = 'wrong_document';
    server.failUploadDocument = 'Aadhaar';
    renderRouter(routes, { initialUrl: `/members/${memberId()}/documents/ration_card` });
    fireEvent.press(await screen.findByText('Add pages'));
    fireEvent.press(await screen.findByText('Take a photo'));
    const read = await screen.findByText('Read it');
    await act(async () => fireEvent.press(read));

    expect(await screen.findByText('This looks like a different document')).toBeTruthy();
    expect(screen.getByText(/This looks like "Aadhaar", not the document you chose/)).toBeTruthy();
    expect(screen.queryByText(/better light/)).toBeNull();
    expect(screen.getByLabelText('Remove page 1')).toBeVisible();
  });

  it('asks for better light when a document cannot be read', async () => {
    server.failUpload = 'unreadable_document';
    renderRouter(routes, { initialUrl: `/members/${memberId()}/documents/policy` });
    fireEvent.press(await screen.findByText('Add pages'));
    fireEvent.press(await screen.findByText('Take a photo'));
    const read = await screen.findByText('Read it');
    await act(async () => fireEvent.press(read));

    expect(await screen.findByText(/couldn't read this document/)).toBeTruthy();
    expect(screen.getByLabelText('Remove page 1')).toBeVisible();
  });
});

describe('the schemes that may apply', () => {
  it('never says "Likely" while the rules are unchecked: it says "May apply", with one notice', async () => {
    server.facts[memberId()] = { state: 'MH', ration_card_type: 'orange', esic_status: 'none' };
    renderRouter(routes, { initialUrl: `/members/${memberId()}/eligibility` });

    expect(await screen.findByText('Ayushman Vay Vandana (PM-JAY 70+)')).toBeTruthy();
    expect(screen.getAllByText('May apply')).toHaveLength(2);
    expect(screen.queryByText('Likely')).toBeNull();
    expect(screen.getByText(/Papa is 7\d\. The 70\+ card is reported/)).toBeTruthy();
    // One notice for each finding resting on a rule nobody has checked.
    expect(screen.getAllByText('Not checked against an official source yet')).toHaveLength(2);
    expect(screen.getAllByText(/Where to check/).length).toBeGreaterThan(0);
  });

  it('says "Likely", with the date, once the rules have a source', async () => {
    server.eligibilityVerified = true;
    server.facts[memberId()] = { state: 'MH', ration_card_type: 'orange', esic_status: 'none' };
    renderRouter(routes, { initialUrl: `/members/${memberId()}/eligibility` });

    expect(await screen.findAllByText('Likely')).toHaveLength(2);
    expect(screen.queryByText('May apply')).toBeNull();
    expect(screen.getAllByText('Checked on 1 Dec 2026').length).toBeGreaterThan(0);
    expect(screen.queryByText('Not checked against an official source yet')).toBeNull();
  });

  it('never gives a white ration card a yes or a no', async () => {
    server.facts[memberId()] = { state: 'MH', ration_card_type: 'white', esic_status: 'none' };
    renderRouter(routes, { initialUrl: `/members/${memberId()}/eligibility` });

    expect(await screen.findByText('Ask the desk')).toBeTruthy();
    expect(screen.getByText(/Reports differ on whether a white ration card qualifies/)).toBeTruthy();
  });

  it('turns a missing fact into the next step, which opens the document', async () => {
    const router = renderRouter(routes, { initialUrl: `/members/${memberId()}/eligibility` });

    fireEvent.press(await screen.findByText("Add Papa's ration card"));
    await waitFor(() =>
      expect(router.getPathname()).toBe(`/members/${memberId()}/documents/ration_card`),
    );
  });

  it('lists the policies found, and whether they came from a document', async () => {
    server.covers = [{ id: 'c-1', kind: 'group_policy', provider: 'Sample Insurance Co.', source: 'document' }];
    renderRouter(routes, { initialUrl: `/members/${memberId()}/eligibility` });

    expect(await screen.findByText('Sample Insurance Co.')).toBeTruthy();
    expect(screen.getByText('From a document')).toBeTruthy();
  });

  it('always says other schemes may apply, and leads on to the plan', async () => {
    const router = renderRouter(routes, { initialUrl: `/members/${memberId()}/eligibility` });

    expect(await screen.findByText("Other schemes may also apply. Ask the hospital's scheme desk.")).toBeTruthy();
    fireEvent.press(screen.getByText('What to use for an admission'));
    await waitFor(() => expect(router.getPathname()).toBe(`/members/${memberId()}/plan`));
  });

  it('shows the Hindi words for a finding', async () => {
    await i18n.changeLanguage('hi');
    server.facts[memberId()] = { state: 'MH', ration_card_type: 'orange', esic_status: 'none' };
    renderRouter(routes, { initialUrl: `/members/${memberId()}/eligibility` });

    expect((await screen.findAllByText('लागू हो सकती है')).length).toBe(2);
  });
});

describe('filling in by hand', () => {
  it('saves the same facts a document would', async () => {
    // From the hub, so there is somewhere to go back to once it is saved.
    renderRouter(routes, { initialUrl: `/members/${memberId()}/schemes` });
    fireEvent.press(await screen.findByText('Fill in by hand instead'));
    fireEvent.press(await screen.findByText('Orange'));
    fireEvent.press(screen.getByText('Not an ESIC member'));
    await act(async () => fireEvent.press(screen.getByText('Save')));

    await waitFor(() => expect(server.lastFactsSaved).not.toBeNull());
    expect(server.facts[memberId()]).toEqual({ ration_card_type: 'orange', esic_status: 'none' });
  });
});

describe('the labels', () => {
  const finding = (status: Finding['status'], verified: boolean): Finding => ({
    scheme: 'pmjay_70plus',
    status,
    verified,
    reasons: [],
  });

  it('says "may apply" for a likely finding until its rules are checked', () => {
    expect(findingLabel(finding('likely', false))).toBe('may_apply');
    expect(findingLabel(finding('likely', true))).toBe('likely');
    expect(findingLabel(finding('ask_desk', false))).toBe('ask_desk');
  });
});

describe('every key the API can send has words in three languages', () => {
  const reasons = Object.keys(en.eligibility.reason);
  const dig = (tree: unknown, path: string[]): unknown =>
    path.reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], tree);

  it.each([
    ['en', en],
    ['hi', hi],
    ['mr', mr],
  ])('%s: reasons, schemes, labels, cards, documents and questions', (_lang, tree) => {
    const missing: string[] = [];
    for (const r of reasons) if (!dig(tree, ['eligibility', 'reason', r])) missing.push(`reason.${r}`);
    for (const s of ['pmjay_70plus', 'mjpjay', 'esic'])
      if (!dig(tree, ['schemes', 'names', s])) missing.push(`names.${s}`);
    for (const l of ['likely', 'may_apply', 'ask_desk', 'needs_info', 'not_indicated'])
      if (!dig(tree, ['schemes', 'labels', l])) missing.push(`labels.${l}`);
    for (const c of ['antyodaya', 'annapurna', 'yellow', 'orange', 'white', 'other', 'none'])
      if (!dig(tree, ['schemes', 'cards', c])) missing.push(`cards.${c}`);
    for (const e of ['insured_person', 'dependant', 'none'])
      if (!dig(tree, ['schemes', 'esic', e])) missing.push(`esic.${e}`);
    for (const d of ['ration_card', 'esic_card', 'policy']) {
      if (!dig(tree, ['schemes', 'docs', d, 'title'])) missing.push(`docs.${d}`);
      if (!dig(tree, ['schemes', 'doc', 'titles', d])) missing.push(`titles.${d}`);
    }
    for (const q of ['date_of_birth', 'state', 'ration_card', 'esic'])
      if (!dig(tree, ['schemes', 'result', 'questions', q])) missing.push(`questions.${q}`);
    expect(missing).toEqual([]);
  });

  it('has a reason for every one the API can send', () => {
    // Kept in step with api/eligibility.py: a new reason there must be added here.
    expect(reasons.sort()).toEqual(
      [
        'age_needed', 'under_70', 'age_70_or_over', 'other_cover_does_not_disqualify', 'state_needed',
        'maharashtra_only', 'ration_card_needed', 'card_type_listed', 'desk_checks_documents',
        'white_card_disputed', 'card_not_listed', 'esic_needed', 'not_an_esic_member',
        'esic_insured_person', 'esic_pmjay_hospital_access', 'esic_dependant_conditions', 'other_schemes',
      ].sort(),
    );
  });
});
