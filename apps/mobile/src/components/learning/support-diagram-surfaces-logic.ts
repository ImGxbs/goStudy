/**
 * Piloto D front 2 (new surfaces): which support diagram, if any,
 * each new surface may show. Pure logic over the conservative
 * matcher (diagrams-logic) — generic for any diagram id, present
 * or future; no diagram is named here.
 *
 * Flashcard: the diagram exists ONLY on the back. `revealed`
 * false always yields null, so the front (and the Home carousel
 * preview, which shows fronts) can never carry a diagram or a
 * visual hint of the answer. The match prompt is the FRONT text
 * only: the back may cite other topics and false-positive, the
 * same reason the question explanation is never matched. A card
 * whose front is generic ("O que é isso?") simply gets none —
 * absence is fine, a wrong diagram teaches wrong.
 *
 * Lesson: prompt is the lesson title plus the module name when
 * known; the long description/transcript never enters, for the
 * same reason. Subject must agree when known; ambiguous (2+
 * matches) yields none (matcher rule).
 */
import { matchSupportDiagram, type SupportDiagramId } from "../../assets/diagrams-logic";

export function flashcardSupportDiagramId(query: {
  /** Front text as shown pre-reveal (cloze already blanked). */
  front: string;
  subjectName?: string | null | undefined;
  /** True only while the back face is showing. */
  revealed: boolean;
}): SupportDiagramId | null {
  if (!query.revealed) return null;
  return matchSupportDiagram({ prompt: query.front, subjectName: query.subjectName });
}

export function lessonSupportDiagramId(query: {
  title: string;
  moduleName?: string | null | undefined;
  subjectName?: string | null | undefined;
}): SupportDiagramId | null {
  const prompt = [query.title, query.moduleName].filter(Boolean).join(". ");
  return matchSupportDiagram({ prompt, subjectName: query.subjectName });
}
