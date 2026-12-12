import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/auth-context';
import { AppHeader } from '@/components/app-header';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Chip } from '@/components/chip';
import { OptionChips } from '@/components/option-chips';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { useToast } from '@/components/toast';
import { readMember } from '@/data/members-api';
import {
  DOCUMENT_KINDS,
  HOME_STATE,
  OTHER_STATE,
  readFacts,
  saveFacts,
  type DocumentKind,
  type Facts,
} from '@/data/schemes-api';
import { lookup } from '@/data/stack-copy';
import { listCovers } from '@/data/stack-api';
import { useAsync } from '@/hooks/use-async';
import { formatDate } from '@/i18n/dates';

type StateChoice = typeof HOME_STATE | typeof OTHER_STATE;

/**
 * Where finding a member's schemes starts. The date of birth and state are
 * asked for, never read from Aadhaar. Documents are all optional, and each
 * one is read into facts the family confirms before anything is saved.
 */
export default function SchemesHubScreen() {
  const { memberId } = useLocalSearchParams<{ memberId: string }>();
  const { t } = useTranslation();
  const toast = useToast();
  const { state } = useAuth();
  const token = state.status === 'signedIn' ? state.token : null;
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!token) throw new Error('signed out');
    const [member, facts, covers] = await Promise.all([
      readMember(token, memberId),
      readFacts(token, memberId),
      listCovers(token, memberId),
    ]);
    return { name: member.name, facts, policies: covers.length };
  }, [token, memberId]);
  const loaded = useAsync(load);
  const { reload } = loaded;
  // Coming back from a document, the row should say it was added.
  useFocusEffect(useCallback(() => void reload(), [reload]));

  if (!token) return null;
  const header = <AppHeader title={t('schemes.hubTitle')} showBack />;

  if (loaded.status === 'loading') {
    return (
      <Screen header={header}>
        <Text color="ink2">{t('common.loading')}</Text>
      </Screen>
    );
  }
  if (loaded.status === 'error') {
    return (
      <Screen header={header}>
        <Text>{t('common.loadFailed')}</Text>
        <Button variant="secondary" label={t('common.tryAgain')} onPress={reload} />
      </Screen>
    );
  }

  const { name, facts, policies } = loaded.value;
  const choice: StateChoice | undefined = facts.state
    ? facts.state === HOME_STATE
      ? HOME_STATE
      : OTHER_STATE
    : undefined;

  const chooseState = async (next: StateChoice) => {
    setSaving(true);
    try {
      await saveFacts(token, memberId, { ...facts, state: next });
      reload();
    } catch {
      toast(t('schemes.facts.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const added = (kind: DocumentKind, current: Facts): string | undefined => {
    if (kind === 'ration_card' && current.rationCardType) {
      return lookup(t, `schemes.cards.${current.rationCardType}`);
    }
    if (kind === 'esic_card' && current.esicStatus) {
      return lookup(t, `schemes.esic.${current.esicStatus}`);
    }
    if (kind === 'policy' && policies > 0) return t('schemes.policiesAdded', { count: policies });
    return undefined;
  };

  const openDocument = (kind: DocumentKind) =>
    router.push({ pathname: '/members/[memberId]/documents/[kind]', params: { memberId, kind } });

  return (
    <Screen header={header}>
      <View style={styles.stack}>
        <Text color="ink2">{t('schemes.hubIntro')}</Text>

        <Text variant="small" weight="semibold" color="ink2">
          {t('schemes.about', { name })}
        </Text>
        <Card style={styles.card}>
          <View style={styles.row}>
            <View style={styles.text}>
              <Text variant="small" color="ink2">
                {t('schemes.dob')}
              </Text>
              <Text weight="bold">
                {facts.dateOfBirth
                  ? `${formatDate(t, facts.dateOfBirth)} · ${t('schemes.age', { age: facts.age ?? '' })}`
                  : t('schemes.dobMissing')}
              </Text>
            </View>
            <Button
              variant="quiet"
              label={facts.dateOfBirth ? t('schemes.dobChange') : t('schemes.dobAdd')}
              onPress={() => router.push({ pathname: '/members/new', params: { memberId } })}
            />
          </View>
          <Text variant="small" color="ink2">
            {t('schemes.state')}
          </Text>
          <OptionChips<StateChoice>
            value={choice}
            onChange={(next) => void (saving ? undefined : chooseState(next))}
            options={[
              { value: HOME_STATE, label: t('schemes.stateHome') },
              { value: OTHER_STATE, label: t('schemes.stateOther') },
            ]}
          />
          {choice ? null : (
            <Text variant="small" color="ink2">
              {t('schemes.stateMissing')}
            </Text>
          )}
        </Card>

        <Text variant="small" weight="semibold" color="ink2">
          {t('schemes.documents')}
        </Text>
        {DOCUMENT_KINDS.map((kind) => {
          const what = added(kind, facts);
          return (
            <Card key={kind} style={styles.card}>
              <View style={styles.row}>
                <View style={styles.text}>
                  <Text weight="bold">{lookup(t, `schemes.docs.${kind}.title`)}</Text>
                  <Text variant="small" color="ink2">
                    {lookup(t, `schemes.docs.${kind}.body`, { name })}
                  </Text>
                  {what ? <Chip tone="green" label={t('schemes.docAdded', { what })} /> : null}
                </View>
                <Button
                  variant="secondary"
                  label={what ? t('schemes.change') : t('schemes.add')}
                  onPress={() => openDocument(kind)}
                />
              </View>
            </Card>
          );
        })}

        <Text variant="small" color="ink2">
          {t('schemes.privacy')}
        </Text>

        <Button
          label={t('schemes.seeSchemes')}
          onPress={() => router.push({ pathname: '/members/[memberId]/eligibility', params: { memberId } })}
        />
        <Button
          variant="quiet"
          label={t('schemes.byHand')}
          onPress={() => router.push({ pathname: '/members/[memberId]/facts', params: { memberId } })}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  card: { padding: 14, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  text: { gap: 4, flexShrink: 1, alignItems: 'flex-start' },
});
