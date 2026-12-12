import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/auth-context';
import { AddPagesButton } from '@/components/add-pages';
import { AppHeader } from '@/components/app-header';
import { Banner } from '@/components/banner';
import { Button } from '@/components/button';
import { OptionChips } from '@/components/option-chips';
import { PagePreview } from '@/components/page-preview';
import { Segmented } from '@/components/segmented';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { useToast } from '@/components/toast';
import { Gutter } from '@/constants/theme';
import type { ScannedPage } from '@/data/cases-api';
import {
  DOCUMENT_KINDS,
  readDocument,
  readFacts,
  saveFacts,
  type DocumentKind,
  type DocumentRead,
  type EsicStatus,
  type PolicyRead,
  type RationCard,
} from '@/data/schemes-api';
import { documentErrorMessage, documentErrorTitle } from '@/data/schemes-copy';
import { addCover, type CoverKind } from '@/data/stack-api';
import { lookup } from '@/data/stack-copy';
import { MAX_PAGES, usePagePicker } from '@/hooks/use-page-picker';
import { usePalette } from '@/hooks/use-palette';
import { formatINR } from '@/lib/format';

const RATION_CHOICES: RationCard[] = ['antyodaya', 'annapurna', 'yellow', 'orange', 'white', 'other'];
const ESIC_CHOICES: EsicStatus[] = ['insured_person', 'dependant'];
const POLICY_CHOICES: Extract<CoverKind, 'group_policy' | 'personal_policy' | 'super_topup'>[] = [
  'group_policy',
  'personal_policy',
  'super_topup',
];

/**
 * Adding one document: take its pages, have it read, then confirm what was
 * found. Reading saves nothing. The family sees the facts, corrects them,
 * and only "Yes, save this" writes them. No card or policy number is read.
 */
export default function DocumentScreen() {
  const { memberId, kind } = useLocalSearchParams<{ memberId: string; kind: string }>();
  const { t } = useTranslation();
  const palette = usePalette();
  const { state } = useAuth();
  const picker = usePagePicker();
  const [reading, setReading] = useState(false);
  const [failure, setFailure] = useState<{ title: string; body: string } | null>(null);
  const [found, setFound] = useState<DocumentRead | null>(null);

  if (state.status !== 'signedIn') return null;
  if (!(DOCUMENT_KINDS as string[]).includes(kind)) return null;
  const documentKind = kind as DocumentKind;
  const token = state.token;
  const { pages, preparing } = picker;
  const ready = pages.length > 0 || preparing;
  const title = lookup(t, `schemes.doc.titles.${documentKind}`);

  const read = async (chosen: ScannedPage[]) => {
    setFailure(null);
    setReading(true);
    try {
      setFound(await readDocument(token, memberId, documentKind, chosen));
    } catch (error) {
      // The pages stay, so a retry doesn't mean photographing them again.
      setFailure({ title: documentErrorTitle(t, error), body: documentErrorMessage(t, error, MAX_PAGES) });
    } finally {
      setReading(false);
    }
  };

  if (reading) {
    return (
      <SafeAreaView
        style={[styles.fill, styles.waiting, { backgroundColor: palette.app }]}
        edges={['top', 'left', 'right', 'bottom']}>
        <ActivityIndicator size="large" color={palette.indigo} />
        <Text variant="title" weight="bold" style={styles.waitingTitle}>
          {t('schemes.doc.reading')}
        </Text>
        <Text color="ink2" style={styles.centred}>
          {t('schemes.doc.readingBody')}
        </Text>
      </SafeAreaView>
    );
  }

  if (found) {
    return (
      <SafeAreaView style={[styles.fill, { backgroundColor: palette.app }]} edges={['top', 'left', 'right', 'bottom']}>
        <AppHeader title={t('schemes.doc.confirmTitle')} showBack />
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text color="ink2">{t('schemes.doc.confirmIntro')}</Text>
          <Confirm
            token={token}
            memberId={memberId}
            kind={documentKind}
            found={found}
            onReread={() => setFound(null)}
          />
          <Text variant="small" color="ink2">
            {t('schemes.doc.noNumber')}
          </Text>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: palette.app }]} edges={['top', 'left', 'right', 'bottom']}>
      <AppHeader title={title} showBack />
      <ScrollView contentContainerStyle={styles.body}>
        {failure ? <Banner tone="amber" icon="alert-circle" title={failure.title} body={failure.body} /> : null}
        <Text color="ink2" style={styles.hint}>
          {pages.length > 0
            ? t('schemes.doc.hintCaptured', { count: pages.length })
            : t('schemes.doc.hintEmpty')}
        </Text>
        <View style={styles.thumbs}>
          {pages.map((page, index) => (
            <PagePreview
              key={`${page.uri}-${index}`}
              page={page}
              number={index + 1}
              alone={pages.length === 1}
              onRemove={() => {
                setFailure(null);
                picker.removePage(index);
              }}
            />
          ))}
        </View>
      </ScrollView>
      <View style={styles.controls}>
        {ready ? (
          <Button icon="file-text" label={t('schemes.doc.read')} onPress={() => void read(pages)} loading={preparing} />
        ) : null}
        <AddPagesButton
          variant={ready ? 'secondary' : 'primary'}
          label={pages.length > 0 ? t('scan.addAnotherPage') : t('scan.addPages')}
          picker={picker}
          onPicked={() => setFailure(null)}
        />
      </View>
    </SafeAreaView>
  );
}

type ConfirmProps = {
  token: string;
  memberId: string;
  kind: DocumentKind;
  found: DocumentRead;
  onReread: () => void;
};

function Confirm(props: ConfirmProps) {
  if (props.kind === 'ration_card') return <ConfirmRation {...props} />;
  if (props.kind === 'esic_card') return <ConfirmEsic {...props} />;
  return <ConfirmPolicy {...props} />;
}

/** Back to the hub, which shows the document as added. */
const done = (memberId: string) =>
  router.replace({ pathname: '/members/[memberId]/schemes', params: { memberId } });

function SaveButtons({
  disabled,
  saving,
  onSave,
  onReread,
}: {
  disabled: boolean;
  saving: boolean;
  onSave: () => void;
  onReread: () => void;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.actions}>
      {disabled ? (
        <Text variant="small" color="ink2">
          {t('schemes.doc.chooseOne')}
        </Text>
      ) : null}
      <Button label={t('schemes.doc.save')} onPress={onSave} loading={saving} disabled={disabled} />
      <Button variant="quiet" label={t('schemes.doc.retake')} onPress={onReread} />
    </View>
  );
}

function ConfirmRation({ token, memberId, found, onReread }: ConfirmProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const read = found.rationCard?.cardType;
  const [card, setCard] = useState<RationCard | undefined>(
    read && read !== 'unknown' ? read : undefined,
  );
  const [saving, setSaving] = useState(false);

  const save = useCallback(async () => {
    if (!card) return;
    setSaving(true);
    try {
      // The API takes the whole set, so what is already known is sent back.
      const facts = await readFacts(token, memberId);
      await saveFacts(token, memberId, { ...facts, rationCardType: card });
      done(memberId);
    } catch {
      setSaving(false);
      toast(t('schemes.doc.saveFailed'));
    }
  }, [card, token, memberId, toast, t]);

  return (
    <View style={styles.stack}>
      <Text variant="small" weight="semibold" color="ink2">
        {t('schemes.doc.cardType')}
      </Text>
      <OptionChips<RationCard>
        value={card}
        onChange={setCard}
        options={RATION_CHOICES.map((c) => ({ value: c, label: lookup(t, `schemes.cards.${c}`) }))}
      />
      {found.rationCard?.cardText ? (
        <Text variant="small" color="ink2">
          {t('schemes.doc.printed', { text: found.rationCard.cardText })}
        </Text>
      ) : null}
      <SaveButtons disabled={!card} saving={saving} onSave={save} onReread={onReread} />
    </View>
  );
}

function ConfirmEsic({ token, memberId, found, onReread }: ConfirmProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const read = found.esicCard?.role;
  const [role, setRole] = useState<EsicStatus | undefined>(read && read !== 'unknown' ? read : undefined);
  const [saving, setSaving] = useState(false);

  const save = useCallback(async () => {
    if (!role) return;
    setSaving(true);
    try {
      const facts = await readFacts(token, memberId);
      await saveFacts(token, memberId, { ...facts, esicStatus: role });
      done(memberId);
    } catch {
      setSaving(false);
      toast(t('schemes.doc.saveFailed'));
    }
  }, [role, token, memberId, toast, t]);

  return (
    <View style={styles.stack}>
      <Text variant="small" weight="semibold" color="ink2">
        {t('schemes.doc.role')}
      </Text>
      <OptionChips<EsicStatus>
        value={role}
        onChange={setRole}
        options={ESIC_CHOICES.map((r) => ({ value: r, label: lookup(t, `schemes.esic.${r}`) }))}
      />
      <SaveButtons disabled={!role} saving={saving} onSave={save} onReread={onReread} />
    </View>
  );
}

type YesNo = 'yes' | 'no' | 'unsure';

const roomOf = (policy: PolicyRead | undefined): YesNo =>
  policy?.roomRent === 'capped' ? 'yes' : policy?.roomRent === 'not_capped' ? 'no' : 'unsure';

function ConfirmPolicy({ token, memberId, found, onReread }: ConfirmProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const policy = found.policy;
  const [kind, setKind] = useState<(typeof POLICY_CHOICES)[number] | undefined>(
    policy && policy.kind !== 'unknown' ? policy.kind : undefined,
  );
  const [insurer, setInsurer] = useState(policy?.insurer ?? '');
  const [room, setRoom] = useState<YesNo>(roomOf(policy));
  const [coPay, setCoPay] = useState(policy?.coPayPercent === undefined ? '' : String(policy.coPayPercent));
  const [deductible, setDeductible] = useState(
    policy?.deductible === undefined ? '' : String(policy.deductible),
  );
  const [errors, setErrors] = useState<{ coPay?: string; deductible?: string }>({});
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!kind) return;
    const coPayValue = coPay.trim() === '' ? undefined : Number(coPay);
    const deductibleValue = deductible.trim() === '' ? undefined : Number(deductible);
    const found: typeof errors = {};
    if (kind !== 'super_topup' && coPayValue !== undefined && !(coPayValue >= 0 && coPayValue <= 100)) {
      found.coPay = t('stack.form.invalidPercent');
    }
    if (kind === 'super_topup' && deductibleValue !== undefined && !(deductibleValue >= 0)) {
      found.deductible = t('stack.form.invalidNumber');
    }
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    try {
      await addCover(token, memberId, {
        kind,
        provider: insurer.trim() || undefined,
        roomRentCapped: kind !== 'super_topup' && room !== 'unsure' ? room === 'yes' : undefined,
        deductible: kind === 'super_topup' ? deductibleValue : undefined,
        copayPercent: kind !== 'super_topup' ? coPayValue : undefined,
        source: 'document',
      });
      done(memberId);
    } catch {
      setSaving(false);
      toast(t('schemes.doc.saveFailed'));
    }
  };

  return (
    <View style={styles.stack}>
      <Text variant="small" weight="semibold" color="ink2">
        {t('schemes.doc.policyKind')}
      </Text>
      <OptionChips
        value={kind}
        onChange={setKind}
        options={POLICY_CHOICES.map((k) => ({ value: k, label: lookup(t, `stack.kinds.${k}`) }))}
      />
      <TextField label={t('schemes.doc.insurer')} value={insurer} onChangeText={setInsurer} maxLength={80} />
      {policy?.sumInsured !== undefined ? (
        <View>
          <Text variant="small" weight="semibold" color="ink2">
            {t('schemes.doc.sumInsured')}
          </Text>
          <Text weight="bold">{formatINR(policy.sumInsured)}</Text>
        </View>
      ) : null}
      {kind === 'super_topup' ? (
        <TextField
          label={t('schemes.doc.deductible')}
          value={deductible}
          onChangeText={setDeductible}
          keyboardType="number-pad"
          error={errors.deductible}
        />
      ) : (
        <>
          <Text variant="small" weight="semibold" color="ink2">
            {t('schemes.doc.roomRent')}
          </Text>
          <Segmented<YesNo>
            value={room}
            onChange={setRoom}
            options={[
              { value: 'yes', label: t('stack.form.yes') },
              { value: 'no', label: t('stack.form.no') },
              { value: 'unsure', label: t('stack.form.notSure') },
            ]}
          />
          {policy?.roomRentText ? (
            <Text variant="small" color="ink2">
              {t('schemes.doc.roomRentPrinted', { text: policy.roomRentText })}
            </Text>
          ) : null}
          <TextField
            label={t('schemes.doc.coPay')}
            value={coPay}
            onChangeText={setCoPay}
            keyboardType="decimal-pad"
            error={errors.coPay}
          />
        </>
      )}
      {policy && policy.insuredNames.length > 0 ? (
        <Text variant="small" color="ink2">
          {t('schemes.doc.insured', { names: policy.insuredNames.join(', ') })}
        </Text>
      ) : null}
      <SaveButtons disabled={!kind} saving={saving} onSave={() => void save()} onReread={onReread} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  waiting: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: Gutter, gap: 8 },
  waitingTitle: { marginTop: 12 },
  centred: { textAlign: 'center' },
  body: { paddingHorizontal: Gutter, paddingBottom: 18, gap: 14 },
  hint: { textAlign: 'center', marginTop: 4 },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' },
  controls: { padding: Gutter, gap: 10 },
  stack: { gap: 12 },
  actions: { gap: 8, marginTop: 4 },
});
