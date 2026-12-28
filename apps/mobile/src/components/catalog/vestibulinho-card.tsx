/**
 * Slice 8 — honest institution card for vestibulinho tracks:
 * real exam format from the last verified edition, entry/age
 * note, documented variants, and question-bank coverage (own
 * official bank vs similar vestibulinho questions, never
 * relabeled). Shown in catalog track exploration and in the
 * Simulado setup, always with "confira no edital".
 */
import { Linking, View } from "react-native";
import { Text } from "../app-text";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

import type { VestibulinhoInstitution } from "../../catalog/vestibulinho-logic";
import { useUiStore } from "../../store/ui-store";
import { AppButton } from "../app-button";
import { Card } from "../card";
import { Notice, useLearningStyles } from "../learning/shared";
import { SectionHeader } from "../section-header";

export function vestibulinhoFormatLine(institution: VestibulinhoInstitution, t: TFunction): string {
  const essay =
    institution.format.essay === "scored"
      ? t("vestibulinho.essayScored")
      : institution.format.essay === "eliminatory"
        ? t("vestibulinho.essayEliminatory")
        : t("vestibulinho.essayNone");
  return t("vestibulinho.formatLine", {
    questions: institution.format.questions,
    minutes: institution.format.minutes,
    essay,
  });
}

export function VestibulinhoCard({ institution }: { institution: VestibulinhoInstitution }) {
  const { t } = useTranslation();
  const styles = useLearningStyles();
  const locale = useUiStore((state) => state.locale);
  return (
    <Card>
      <View style={styles.actions}>
        <SectionHeader
          title={t("vestibulinho.simuladoFormatTitle")}
          icon="clipboard-text-outline"
          subtitle={vestibulinhoFormatLine(institution, t)}
        />
        <Notice
          origin="static"
          tone={institution.ownBanca ? "success" : "warning"}
          icon={institution.ownBanca ? "check-circle-outline" : "information-outline"}
          text={
            institution.ownBanca
              ? t("vestibulinho.coverageOwn", { count: institution.ownApproxGated ?? 0 })
              : t("vestibulinho.coverageSimilar")
          }
        />
        <Text style={styles.body}>{institution.entryNote[locale]}</Text>
        {institution.variantNote ? (
          <Text style={styles.body}>{institution.variantNote[locale]}</Text>
        ) : null}
        {institution.format.distributionEstimated ? (
          <Notice
            tone="primary"
            icon="information-outline"
            text={t("vestibulinho.distributionEstimated")}
          />
        ) : null}
        <Text style={styles.caption}>
          {t("vestibulinho.checkEdital", { edition: institution.evidenceEdition })}
        </Text>
        <Text style={styles.caption}>
          {t(
            institution.sourceKind === "official"
              ? "vestibulinho.sourceOfficial"
              : "vestibulinho.sourceSecondary",
            { source: institution.sourceName },
          )}
        </Text>
        <AppButton
          label={t("content.calendarOpenSource")}
          icon="open-in-new"
          variant="tonal"
          onPress={() => void Linking.openURL(institution.sourceUrl)}
        />
      </View>
    </Card>
  );
}
