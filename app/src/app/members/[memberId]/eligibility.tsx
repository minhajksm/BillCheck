import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/auth-context';
import { AppHeader } from '@/components/app-header';
import { Banner } from '@/components/banner';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Chip } from '@/components/chip';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { readMember } from '@/data/members-api';
import { readEligibility, type Finding } from '@/data/schemes-api';
import { checkAtFor, findingLabel, LABEL_TONE, reasonText } from '@/data/schemes-copy';
import { lookup } from '@/data/stack-copy';
import { useAsync } from '@/hooks/use-async';
import { formatDate } from '@/i18n/dates';

/** What a missing fact asks for, and where it is given. */
const QUESTION_ROUTE: Record<string, 'date_of_birth' | 'state' | 'ration_card' | 'esic'> = {
  'eligibility.question.date_of_birth': 'date_of_birth',
  'eligibility.question.state': 'state',
  'eligibility.question.ration_card': 'ration_card',
  'eligibility.question.esic': 'esic',
};

/**
 * Which schemes a member's details and documents point to. Every finding
 * says why, and what the reason rests on. A reason nobody has checked against
 * an official source is one "May apply" and one notice, never "eligible".
 */
export default function EligibilityScreen() {
  const { memberId } = useLocalSearchParams<{ memberId: string }>();
  const { t } = useTranslation();
  const { state } = useAuth();
  const token = state.status === 'signedIn' ? state.token : null;

  const load = useCallback(async () => {
    if (!token) throw new Error('signed out');
    const [member, result] = await Promise.all([readMember(token, memberId), readEligibility(token, memberId)]);
    return { member, result };
  }, [token, memberId]);
  const loaded = useAsync(load);
  const { reload } = loaded;
  useFocusEffect(useCallback(() => void reload(), [reload]));

  if (!token) return null;
  const header = <AppHeader title={t('schemes.result.title')} showBack />;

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
        <Text>{t('schemes.result.failed')}</Text>
        <Button variant="secondary" label={t('common.tryAgain')} onPress={reload} />
      </Screen>
    );
  }

  const { member, result } = loaded.value;
  const who = { name: member.name, age: member.age };

  const addFact = (question: string) => {
    switch (QUESTION_ROUTE[question]) {
      case 'date_of_birth':
        return router.push({ pathname: '/members/new', params: { memberId } });
      case 'ration_card':
        return router.push({
          pathname: '/members/[memberId]/documents/[kind]',
          params: { memberId, kind: 'ration_card' },
        });
      case 'esic':
        return router.push({
          pathname: '/members/[memberId]/documents/[kind]',
          params: { memberId, kind: 'esic_card' },
        });
      default:
        return router.push({ pathname: '/members/[memberId]/schemes', params: { memberId } });
    }
  };

  return (
    <Screen header={header}>
      <View style={styles.stack}>
        <Text color="ink2">{t('schemes.result.intro', { name: member.name })}</Text>

        {result.questions.map((question) => (
          <Banner
            key={question}
            tone="indigo"
            icon="plus-circle"
            title={t('schemes.result.nextStep')}
            body={lookup(t, `schemes.result.questions.${question.replace('eligibility.question.', '')}`, {
              name: member.name,
            })}
            onPress={() => addFact(question)}
          />
        ))}

        {result.findings.map((finding) => (
          <FindingCard key={finding.scheme} finding={finding} who={who} />
        ))}

        <Text variant="small" color="ink2">
          {t('eligibility.reason.other_schemes')}
        </Text>

        <Text variant="small" weight="semibold" color="ink2">
          {t('schemes.result.heldTitle')}
        </Text>
        {result.held.length === 0 ? (
          <Text color="ink2">{t('schemes.result.noneHeld')}</Text>
        ) : (
          result.held.map((cover) => (
            <Card key={cover.id} style={styles.card}>
              <Text weight="bold">{lookup(t, `stack.kinds.${cover.kind}`)}</Text>
              {cover.provider ? <Text variant="small">{cover.provider}</Text> : null}
              <Text variant="small" color="ink2">
                {cover.source === 'document' ? t('schemes.result.heldDocument') : t('schemes.result.heldEntered')}
              </Text>
            </Card>
          ))
        )}

        <Button
          label={t('schemes.result.plan')}
          onPress={() => router.push({ pathname: '/members/[memberId]/plan', params: { memberId } })}
        />
      </View>
    </Screen>
  );
}

function FindingCard({ finding, who }: { finding: Finding; who: { name: string; age?: number } }) {
  const { t } = useTranslation();
  const label = findingLabel(finding);
  const checkAt = checkAtFor(finding);
  // Only a reason that rests on a rule has anything to check. "Add a date of
  // birth" and "not an ESIC member" rest on no rule, so they carry no notice.
  const ruled = finding.reasons.filter((r) => r.ruleId !== undefined);
  // The latest date over the rules behind it: when the whole finding was last checked.
  const verifiedOn = ruled
    .map((r) => r.verifiedOn)
    .filter((d): d is string => d !== undefined)
    .sort()
    .at(-1);
  return (
    <Card style={styles.card}>
      <Text weight="bold">{lookup(t, `schemes.names.${finding.scheme}`)}</Text>
      <Chip tone={LABEL_TONE[label]} label={lookup(t, `schemes.labels.${label}`)} />
      {finding.reasons.map((reason, index) => (
        <Text key={`${reason.key}-${index}`} variant="small">
          {reasonText(t, reason, who)}
        </Text>
      ))}
      {ruled.length === 0 ? null : finding.verified && verifiedOn ? (
        <Chip tone="green" label={t('schemes.result.verifiedOn', { date: formatDate(t, verifiedOn) })} />
      ) : (
        <View style={styles.reference}>
          <Chip tone="amber" label={t('schemes.result.unverified')} />
          {checkAt.length > 0 ? (
            <Text variant="faint" color="ink2">
              {t('schemes.result.checkAt', { where: checkAt.join('; ') })}
            </Text>
          ) : null}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  card: { padding: 14, gap: 8, alignItems: 'flex-start' },
  reference: { gap: 6, alignItems: 'flex-start' },
});
