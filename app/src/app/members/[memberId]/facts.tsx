import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/auth-context';
import { AppHeader } from '@/components/app-header';
import { Button } from '@/components/button';
import { OptionChips } from '@/components/option-chips';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { useToast } from '@/components/toast';
import {
  ESIC_STATUSES,
  RATION_CARDS,
  readFacts,
  saveFacts,
  type EsicStatus,
  type Facts,
  type RationCard,
} from '@/data/schemes-api';
import { lookup } from '@/data/stack-copy';
import { useAsync } from '@/hooks/use-async';

/** The same facts documents give, for a family without the paper to hand. */
export default function FactsScreen() {
  const { memberId } = useLocalSearchParams<{ memberId: string }>();
  const { t } = useTranslation();
  const { state } = useAuth();
  const token = state.status === 'signedIn' ? state.token : null;

  const load = useCallback(async () => {
    if (!token) throw new Error('signed out');
    return readFacts(token, memberId);
  }, [token, memberId]);
  const loaded = useAsync(load);

  if (!token) return null;
  const header = <AppHeader title={t('schemes.facts.title')} showBack />;
  if (loaded.status !== 'ready') {
    return (
      <Screen header={header}>
        <Text color="ink2">{loaded.status === 'loading' ? t('common.loading') : t('common.loadFailed')}</Text>
      </Screen>
    );
  }
  return (
    <Screen header={header}>
      <FactsForm token={token} memberId={memberId} initial={loaded.value} />
    </Screen>
  );
}

function FactsForm({ token, memberId, initial }: { token: string; memberId: string; initial: Facts }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [ration, setRation] = useState<RationCard | undefined>(initial.rationCardType);
  const [esic, setEsic] = useState<EsicStatus | undefined>(initial.esicStatus);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await saveFacts(token, memberId, { ...initial, rationCardType: ration, esicStatus: esic });
      router.back();
    } catch {
      setSaving(false);
      toast(t('schemes.facts.saveFailed'));
    }
  };

  return (
    <>
      <Text color="ink2" style={styles.gap}>
        {t('schemes.facts.intro')}
      </Text>
      <Text variant="small" weight="semibold" color="ink2" style={styles.gap}>
        {t('schemes.facts.ration')}
      </Text>
      <OptionChips<RationCard>
        value={ration}
        onChange={setRation}
        options={RATION_CARDS.map((card) => ({ value: card, label: lookup(t, `schemes.cards.${card}`) }))}
      />
      <Text variant="small" weight="semibold" color="ink2" style={styles.gap}>
        {t('schemes.facts.esic')}
      </Text>
      <OptionChips<EsicStatus>
        value={esic}
        onChange={setEsic}
        options={ESIC_STATUSES.map((status) => ({ value: status, label: lookup(t, `schemes.esic.${status}`) }))}
      />
      <Button label={t('schemes.facts.save')} loading={saving} onPress={save} />
    </>
  );
}

const styles = StyleSheet.create({ gap: { marginBottom: 8, marginTop: 8 } });
