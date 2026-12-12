import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { useAuth } from "@/auth/auth-context";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { Screen } from "@/components/screen";
import { Text } from "@/components/text";
import { useToast } from "@/components/toast";
import { coverSummary, lookup } from "@/data/stack-copy";
import { deleteCover, listCovers, type Cover } from "@/data/stack-api";
import { useAsync } from "@/hooks/use-async";

/**
 * What a person is covered by, and the way to "what should we use for this
 * admission". A cover is only what choosing between them needs: its kind,
 * who provides it and a few terms. No policy numbers are asked for.
 */
export default function CoversScreen() {
  const { memberId } = useLocalSearchParams<{ memberId: string }>();
  const { t } = useTranslation();
  const toast = useToast();
  const { state } = useAuth();
  const token = state.status === "signedIn" ? state.token : null;
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) throw new Error("signed out");
    return listCovers(token, memberId);
  }, [token, memberId]);
  const loaded = useAsync(load);

  const { reload } = loaded;
  useFocusEffect(useCallback(() => void reload(), [reload]));

  if (!token) return null;

  const remove = async (cover: Cover) => {
    setRemoving(cover.id);
    try {
      await deleteCover(token, memberId, cover.id);
      reload();
    } catch {
      toast(t("stack.removeFailed"));
    } finally {
      setRemoving(null);
    }
  };

  const header = <AppHeader title={t("stack.coversTitle")} showBack />;

  if (loaded.status === "loading") {
    return (
      <Screen header={header}>
        <Text color="ink2">{t("common.loading")}</Text>
      </Screen>
    );
  }
  if (loaded.status === "error") {
    return (
      <Screen header={header}>
        <Text>{t("stack.coversFailed")}</Text>
        <Button
          variant="secondary"
          label={t("common.tryAgain")}
          onPress={reload}
        />
      </Screen>
    );
  }

  const covers = loaded.value;
  return (
    <Screen header={header}>
      <View style={styles.list}>
        <Text color="ink2">{t("stack.guide")}</Text>
        {covers.length === 0 ? (
          <Text color="ink2">{t("stack.noCovers")}</Text>
        ) : null}
        {covers.map((cover) => {
          const summary = coverSummary(t, cover);
          return (
            <Card key={cover.id} style={styles.card}>
              <View style={styles.text}>
                <Text weight="bold">
                  {lookup(t, `stack.kinds.${cover.kind}`)}
                </Text>
                {cover.provider ? (
                  <Text variant="small">{cover.provider}</Text>
                ) : null}
                {summary ? (
                  <Text variant="small" color="ink2">
                    {summary}
                  </Text>
                ) : null}
              </View>
              <Button
                variant="quiet"
                label={t("stack.remove")}
                loading={removing === cover.id}
                onPress={() => remove(cover)}
              />
            </Card>
          );
        })}
        <Button
          variant="secondary"
          icon="plus"
          label={t("stack.addCover")}
          onPress={() =>
            router.push({
              pathname: "/members/[memberId]/covers/new",
              params: { memberId },
            })
          }
        />
        <Button
          label={t("stack.seePlan")}
          onPress={() =>
            router.push({
              pathname: "/members/[memberId]/plan",
              params: { memberId },
            })
          }
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12 },
  card: {
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  text: { gap: 2, flexShrink: 1 },
});
