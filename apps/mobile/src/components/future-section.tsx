import { useTranslation } from "react-i18next";

import { EmptyState } from "./empty-state";
import { Screen } from "./screen";

interface FutureSectionProps {
  title: string;
  body: string;
  /** Roadmap stage that delivers this module. */
  stage: number;
}

/**
 * Placeholder tab for a module that arrives in a later stage. States
 * plainly what will live here and when — no fake content or controls.
 */
export function FutureSection({ title, body, stage }: FutureSectionProps) {
  const { t } = useTranslation();
  return (
    <Screen title={title}>
      <EmptyState title={t("placeholders.arrivesInStage", { number: stage })} body={body} />
    </Screen>
  );
}
