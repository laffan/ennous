/**
 * Proofread settings tab — a switch per rule for the harper-core grammar
 * checker. Settings round-trip through `proofreadDisabledRules` (a list
 * of harper rule names that are explicitly OFF). The Rust
 * `list_grammar_rules` command returns the curated rule list at render
 * time so this tab automatically picks up rules added in a future
 * harper upgrade without a code change here.
 */
import { row, switchBox } from "../ui/controls.js";
import { escHtml, group, note } from "./settings-markup.js";

const IS_TAURI = typeof window !== "undefined" && window.__TAURI_INTERNALS__;

let _cachedRules = null;

async function fetchRules() {
  if (_cachedRules) return _cachedRules;
  if (!IS_TAURI) {
    _cachedRules = [
      "SpellCheck", "LongSentences", "RepeatedWords",
      "SentenceCapitalization", "OxfordComma",
    ];
    return _cachedRules;
  }
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    _cachedRules = await invoke("list_grammar_rules");
  } catch (e) {
    console.warn("list_grammar_rules failed:", e);
    _cachedRules = [];
  }
  return _cachedRules;
}

/** A rule's CamelCase name as words: "RepeatedWords" → "Repeated words".
 *  A single capital stays one (`AnA` → "An A"). */
function humanizeRuleName(name) {
  return name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .replace(/ ([A-Z][a-z]+)/g, (word) => (word === " Oxford" ? word : word.toLowerCase()));
}

/** Per-rule descriptions for the curated set in `commands/grammar.rs`.
 *  Kept short (one sentence) — the rule name is the primary signal,
 *  the description is a "what does this catch?" hint underneath.
 *  Anything not in this map falls back to the humanized rule name so a
 *  future harper bump doesn't crash the UI. */
const RULE_DESCRIPTIONS = {
  SpellCheck: "Underline words harper doesn't recognize.",
  LongSentences: "Flag sentences longer than ~40 words.",
  RepeatedWords: "Catch accidentally duplicated words like “the the”.",
  SentenceCapitalization: "Flag sentences that don't start with a capital letter.",
  OxfordComma: "Suggest adding the comma before the final “and” / “or” in a list.",
  NoOxfordComma: "Suggest removing the comma before the final “and” / “or” in a list.",
  ThatWhich: "Distinguish restrictive “that” from non-restrictive “which”.",
  ThenThan: "Catch “then” (sequence) vs “than” (comparison) mixups.",
  ToTwoToo: "Catch confusion between “to”, “two”, and “too”.",
  TheyreConfusions: "Catch confusion between “they're”, “their”, and “there”.",
  ItsContraction: "Flag “its” used where “it's” (it is) is meant.",
  ItsPossessive: "Flag “it's” used where “its” (possessive) is meant.",
  BoringWords: "Flag overused, generic words like “good”, “nice”, “thing”.",
  FillerWords: "Flag fillers like “just”, “really”, “very” that weaken prose.",
  Hedging: "Flag hedging language like “I think”, “sort of”, “kind of”.",
  MoreBetter: "Catch double comparatives like “more better”.",
  LessWorse: "Catch redundant comparisons like “less worse”.",
  VeryUnique: "Flag absolutes paired with intensifiers (e.g. “very unique”).",
  AnA: "Catch incorrect “a” / “an” before vowel sounds.",
  WhomSubjectOfVerb: "Catch “whom” used where “who” (subject) is correct.",
  CompoundNouns: "Suggest spelling compound nouns as one word, two words, or hyphenated.",
  PronounContraction: "Catch missing or incorrect pronoun contractions.",
  PossessiveYour: "Flag “your” used where “you're” (you are) is meant.",
  WereWhere: "Catch confusion between “were” (verb) and “where” (location).",
  Spaces: "Flag inconsistent or extra whitespace.",
  Dashes: "Suggest the right dash variant (hyphen / en / em) for context.",
  EllipsisLength: "Flag ellipses with more or fewer than three dots.",
  QuoteSpacing: "Flag missing or extra whitespace around quotation marks.",
  UnclosedQuotes: "Flag opening quotes without a matching closing quote.",
  CommaFixes: "Suggest comma additions or removals based on common patterns.",
};

function descriptionFor(rule) {
  return RULE_DESCRIPTIONS[rule] || humanizeRuleName(rule);
}

export function renderProofreadTab(settings) {
  const disabled = new Set(settings.proofreadDisabledRules || []);
  const rules = (_cachedRules || []).map((rule) => row({
    label: escHtml(humanizeRuleName(rule)), for: `proofread-rule-${rule}`, help: escHtml(descriptionFor(rule)),
    control: switchBox(`proofread-rule-${rule}`, !disabled.has(rule), { "data-rule": rule }),
  }));

  return group("System", row({
    label: "Spelling and grammar underlines", for: "setting-system-text-checks",
    help: "The ones the operating system draws in any text field, with suggestions on right-click. On the Mac, grammar needs <em>Check Grammar With Spelling</em> ticked in the right-click menu, under Spelling and Grammar. They pause while Spellcheck or Proofread mode is on.",
    control: switchBox("setting-system-text-checks", settings.systemTextChecks !== false),
  }))
  + group("Proofread mode", note("Turn it on from the command palette, in a document. Hover an underline to see the message and suggested replacements."))
  + group("Grammar rules", [
    note("Which ones Proofread mode checks. Long sentences starts off, because it is noisy in longer writing."),
    ...(rules.length ? rules : [note("Loading rules…")]),
  ]);
}

export async function bindProofreadTab(saveSetting, settings, rerender) {
  const systemChecks = document.getElementById("setting-system-text-checks");
  if (systemChecks) {
    systemChecks.addEventListener("change", () => {
      settings.systemTextChecks = systemChecks.checked;
      saveSetting("systemTextChecks", systemChecks.checked);
    });
  }
  if (!systemChecks) return; // another tab is showing
  if (!_cachedRules) {
    await fetchRules();
    rerender();
    return;
  }
  document.querySelectorAll("[data-rule]").forEach((cb) => {
    cb.addEventListener("change", () => {
      const rule = cb.dataset.rule;
      const list = new Set(settings.proofreadDisabledRules || []);
      if (cb.checked) list.delete(rule);
      else list.add(rule);
      const next = Array.from(list).sort();
      settings.proofreadDisabledRules = next;
      saveSetting("proofreadDisabledRules", next);
    });
  });
}
