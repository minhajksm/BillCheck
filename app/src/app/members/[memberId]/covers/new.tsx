import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { useAuth } from "@/auth/auth-context";
import { Button } from "@/components/button";
import { FormScreen } from "@/components/form-screen";
import { Segmented } from "@/components/segmented";
import { Text } from "@/components/text";
import { TextField } from "@/components/text-field";
import { useToast } from "@/components/toast";
import { lookup } from "@/data/stack-copy";
import {
  addCover,
  COVER_KINDS,
  POLICY_KINDS,
  type CoverKind,
} from "@/data/stack-api";
import { usePalette } from "@/hooks/use-palette";

type YesNo = "yes" | "no" | "unsure";

/** Adding a cover. Only the terms that change which cover to use are asked for. */
export default function NewCoverScreen() {
  const { memberId } = useLocalSearchParams<{ memberId: string }>();
  const { t } = useTranslation();
  const toast = useToast();
  const palette = usePalette();
  const { state } = useAuth();
  const token = state.status === "signedIn" ? state.token : null;

  const [kind, setKind] = useState<CoverKind>("pmjay_70plus");
  const [provider, setProvider] = useState("");
  const [roomRent, setRoomRent] = useState<YesNo>("unsure");
  const [deductible, setDeductible] = useState("");
  const [coPay, setCoPay] = useState("");
  const [errors, setErrors] = useState<{ deductible?: string; coPay?: string }>(
    {},
  );
  const [saving, setSaving] = useState(false);

  if (!token) return null;

  const policy = POLICY_KINDS.includes(kind);

  const submit = async () => {
    const found: typeof errors = {};
    const deductibleValue =
      deductible.trim() === "" ? undefined : Number(deductible);
    const coPayValue = coPay.trim() === "" ? undefined : Number(coPay);
    if (
      kind === "super_topup" &&
      deductibleValue !== undefined &&
      !(deductibleValue >= 0)
    )
      found.deductible = t("stack.form.invalidNumber");
    if (
      policy &&
      coPayValue !== undefined &&
      !(coPayValue >= 0 && coPayValue <= 100)
    )
      found.coPay = t("stack.form.invalidPercent");
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    try {
      await addCover(token, memberId, {
        kind,
        provider: provider.trim() || undefined,
        roomRentCapped:
          policy && roomRent !== "unsure" ? roomRent === "yes" : undefined,
        deductible: kind === "super_topup" ? deductibleValue : undefined,
        copayPercent: policy ? coPayValue : undefined,
      });
      router.back();
    } catch {
      setSaving(false);
      toast(t("stack.form.saveFailed"));
    }
  };

  return (
    <FormScreen
      title={t("stack.form.title")}
      footer={
        <Button
          label={t("stack.form.save")}
          loading={saving}
          onPress={submit}
        />
      }
    >
      <Text variant="small" weight="semibold" color="ink2">
        {t("stack.form.kind")}
      </Text>
      <View style={styles.kinds} accessibilityRole="radiogroup">
        {COVER_KINDS.map((option) => {
          const on = option === kind;
          return (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => setKind(option)}
              style={[
                styles.kind,
                {
                  borderColor: on ? palette.indigo : palette.line,
                  backgroundColor: on ? palette.indigoSoft : palette.card,
                },
              ]}
            >
              <Text weight={on ? "bold" : "regular"}>
                {lookup(t, `stack.kinds.${option}`)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {kind === "pmjay_70plus" ? null : (
        <TextField
          label={t("stack.form.provider")}
          value={provider}
          onChangeText={setProvider}
          maxLength={80}
        />
      )}

      {policy ? (
        <>
          <Text variant="small" weight="semibold" color="ink2">
            {t("stack.form.roomRent")}
          </Text>
          <Segmented<YesNo>
            value={roomRent}
            onChange={setRoomRent}
            options={[
              { value: "yes", label: t("stack.form.yes") },
              { value: "no", label: t("stack.form.no") },
              { value: "unsure", label: t("stack.form.notSure") },
            ]}
          />
          <TextField
            label={t("stack.form.coPay")}
            value={coPay}
            onChangeText={setCoPay}
            keyboardType="decimal-pad"
            error={errors.coPay}
          />
        </>
      ) : null}

      {kind === "super_topup" ? (
        <TextField
          label={t("stack.form.deductible")}
          value={deductible}
          onChangeText={setDeductible}
          keyboardType="number-pad"
          error={errors.deductible}
        />
      ) : null}
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  kinds: { gap: 8 },
  kind: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
});
