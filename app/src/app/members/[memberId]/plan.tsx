import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { useAuth } from "@/auth/auth-context";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { Chip } from "@/components/chip";
import { Screen } from "@/components/screen";
import { Segmented } from "@/components/segmented";
import { Text } from "@/components/text";
import { readMember } from "@/data/members-api";
import {
  readPlan,
  type AdmissionType,
  type Plan,
  type PlanStep,
} from "@/data/stack-api";
import { lookup, stepName, stepText } from "@/data/stack-copy";
import { useAsync } from "@/hooks/use-async";
import { formatDate } from "@/i18n/dates";
import { ApiError } from "@/lib/api";

type Room = "yes" | "no" | "unsure";

/**
 * Which cover to use for an admission. It depends on how the patient is
 * admitted, which only the family knows, so it asks: planned or emergency,
 * and whether a private room is wanted. Every line says what it rests on, or
 * that it hasn't been checked against an official source and is a question
 * for the hospital's desk instead.
 */
export default function PlanScreen() {
  const { memberId } = useLocalSearchParams<{ memberId: string }>();
  const { t } = useTranslation();
  const { state } = useAuth();
  const token = state.status === "signedIn" ? state.token : null;
  const [admission, setAdmission] = useState<AdmissionType>("planned");
  const [room, setRoom] = useState<Room>("unsure");

  const loadMember = useCallback(async () => {
    if (!token) throw new Error("signed out");
    return readMember(token, memberId);
  }, [token, memberId]);
  const member = useAsync(loadMember);

  const load = useCallback(async () => {
    if (!token) throw new Error("signed out");
    const wantsPrivateRoom =
      admission === "emergency" || room === "unsure" ? null : room === "yes";
    return readPlan(token, memberId, {
      admissionType: admission,
      wantsPrivateRoom,
    });
  }, [token, memberId, admission, room]);
  const loaded = useAsync(load);

  if (!token) return null;
  const header = <AppHeader title={t("stack.plan.title")} showBack />;

  const controls = (
    <>
      <Text variant="small" weight="semibold" color="ink2">
        {t("stack.plan.admission")}
      </Text>
      <Segmented<AdmissionType>
        value={admission}
        onChange={setAdmission}
        options={[
          { value: "planned", label: t("stack.plan.planned") },
          { value: "emergency", label: t("stack.plan.emergency") },
        ]}
      />
      {admission === "planned" ? (
        <>
          <Text variant="small" weight="semibold" color="ink2">
            {t("stack.plan.room")}
          </Text>
          <Segmented<Room>
            value={room}
            onChange={setRoom}
            options={[
              { value: "yes", label: t("stack.form.yes") },
              { value: "no", label: t("stack.form.no") },
              { value: "unsure", label: t("stack.form.notSure") },
            ]}
          />
        </>
      ) : null}
    </>
  );

  if (loaded.status === "loading") {
    return (
      <Screen header={header}>
        {controls}
        <Text color="ink2">{t("common.loading")}</Text>
      </Screen>
    );
  }
  if (loaded.status === "error") {
    const needsAge =
      loaded.error instanceof ApiError &&
      loaded.error.code === "member_age_needed";
    return (
      <Screen header={header}>
        {controls}
        {needsAge ? (
          <>
            <Text>
              {t("stack.plan.needAge", {
                name: member.status === "ready" ? member.value.name : "",
              })}
            </Text>
            <Button
              variant="secondary"
              label={t("stack.plan.addAge")}
              onPress={() =>
                router.push({ pathname: "/members/new", params: { memberId } })
              }
            />
          </>
        ) : (
          <Text>{t("stack.plan.failed")}</Text>
        )}
      </Screen>
    );
  }

  return (
    <Screen header={header}>
      {controls}
      <PlanView plan={loaded.value} />
    </Screen>
  );
}

function PlanView({ plan }: { plan: Plan }) {
  const { t } = useTranslation();
  // Lines resting on a rule nobody has checked are one notice, not a stack of
  // identical cards: each is a question for the desk, and they say it once.
  const checked = plan.steps.filter((step) => step.confirmed || !step.ruleId);
  const unchecked = plan.steps.filter((step) => !step.confirmed && step.ruleId);
  return (
    <View style={styles.plan}>
      <Text weight="bold">{lookup(t, `stack.plan.modes.${plan.mode}`)}</Text>
      {checked.map((step, index) => (
        <StepCard key={`${step.key}-${index}`} step={step} />
      ))}
      {unchecked.length > 0 ? <AskDeskCard steps={unchecked} /> : null}
      {plan.questions
        .filter((question) => question !== "stack.q.private_room")
        .map((question) => (
          <Text key={question} color="ink2">
            {lookup(
              t,
              `stack.questions.${question.replace(/^stack\.q\./, "")}`,
            )}
          </Text>
        ))}
      <Text variant="small" color="ink2">
        {t("stack.guide")}
      </Text>
    </View>
  );
}

/** Every unchecked line under one heading, one chip and one "where to check". */
function AskDeskCard({ steps }: { steps: PlanStep[] }) {
  const { t } = useTranslation();
  const checkAt = [...new Set(steps.flatMap((step) => step.checkAt))];
  return (
    <Card style={styles.step}>
      <Text weight="bold">{t("stack.askDeskTitle")}</Text>
      <Text variant="small" color="ink2">
        {t("stack.askDeskIntro")}
      </Text>
      {steps.map((step, index) => {
        const topic = lookup(t, `stack.topics.${stepName(step)}`);
        return (
          <Text key={`${step.key}-${index}`}>
            {"• "}
            {t("stack.askDeskItem", {
              topic: topic.charAt(0).toUpperCase() + topic.slice(1),
            })}
          </Text>
        );
      })}
      <View style={styles.reference}>
        <Chip tone="amber" label={t("stack.unverified")} />
        {checkAt.length > 0 ? (
          <Text variant="faint" color="ink2">
            {t("stack.checkAt", { where: checkAt.join("; ") })}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}

/** One checked line of the plan and what it rests on. */
function StepCard({ step }: { step: PlanStep }) {
  const { t } = useTranslation();
  return (
    <Card style={styles.step}>
      <Text>{stepText(t, step)}</Text>
      {step.ruleId ? (
        <View style={styles.reference}>
          {step.verifiedOn ? (
            <Chip
              tone="green"
              label={t("stack.verifiedOn", {
                date: formatDate(t, step.verifiedOn),
              })}
            />
          ) : null}
          {step.checkAt.length > 0 && !step.verifiedOn ? (
            <Text variant="faint" color="ink2">
              {t("stack.checkAt", { where: step.checkAt.join("; ") })}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  plan: { gap: 12 },
  step: { padding: 14, gap: 8 },
  reference: { gap: 6, alignItems: "flex-start" },
});
