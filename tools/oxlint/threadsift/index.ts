import { eslintCompatPlugin } from "@oxlint/plugins";

import { blockedSaysWhyRule } from "./rules/blocked-says-why.ts";
import { codeInPreRule } from "./rules/code-in-pre.ts";
import { countedTextRule } from "./rules/counted-text.ts";
import { focusAfterAwaitRule } from "./rules/focus-after-await.ts";
import { focusPlaceRule } from "./rules/focus-place.ts";
import { idReferenceRule } from "./rules/id-reference.ts";
import { interfaceTextRule } from "./rules/interface-text.ts";
import { keyHandlerRule } from "./rules/key-handler.ts";
import { ageHasAFloorRule } from "./rules/age-has-a-floor.ts";
import { answerBeforeChangeRule } from "./rules/answer-before-change.ts";
import { browserStorageRule } from "./rules/browser-storage.ts";
import { cleanupKeepsDomRule } from "./rules/cleanup-keeps-dom.ts";
import { closeIsNotAVisitRule } from "./rules/close-is-not-a-visit.ts";
import { deferredComparedRule } from "./rules/deferred-compared.ts";
import { errorBoundaryRecoversRule } from "./rules/error-boundary-recovers.ts";
import { exclusiveFlagsRule } from "./rules/exclusive-flags.ts";
import { inPageLinkRule } from "./rules/in-page-link.ts";
import { initialOnlyReadRule } from "./rules/initial-only-read.ts";
import { inputTypingHelpRule } from "./rules/input-typing-help.ts";
import { intervalPausesHiddenRule } from "./rules/interval-pauses-hidden.ts";
import { layerImportsRule } from "./rules/layer-imports.ts";
import { listMarkupRule } from "./rules/list-markup.ts";
import { liveRegionRule } from "./rules/live-region.ts";
import { nativeRefusalRule } from "./rules/native-refusal.ts";
import { leavingExpiresRule } from "./rules/leaving-expires.ts";
import { lockedWhileSendingRule } from "./rules/locked-while-sending.ts";
import { modalAwareKeysRule } from "./rules/modal-aware-keys.ts";
import { moduleSuspenseRule } from "./rules/module-suspense.ts";
import { noAbsentMatchRule } from "./rules/no-absent-match.ts";
import { noAwaitBeforeRethrowRule } from "./rules/no-await-before-rethrow.ts";
import { noClockInRenderRule } from "./rules/no-clock-in-render.ts";
import { noCollapsedUnionRule } from "./rules/no-collapsed-union.ts";
import { noCommentsRule } from "./rules/no-comments.ts";
import { noHoverTitleRule } from "./rules/no-hover-title.ts";
import { noEffectFanOutRule } from "./rules/no-effect-fan-out.ts";
import { noExactScrollRule } from "./rules/no-exact-scroll.ts";
import { noInventedFieldsRule } from "./rules/no-invented-fields.ts";
import { noItemInsertRule } from "./rules/no-item-insert.ts";
import { noLaggingStateRefRule } from "./rules/no-lagging-state-ref.ts";
import { noRestrictedImportTypesRule } from "./rules/no-restricted-import-types.ts";
import { noRoundToLimitRule } from "./rules/no-round-to-limit.ts";
import { noServerValueImportRule } from "./rules/no-server-value-import.ts";
import { noTextComparisonRule } from "./rules/no-text-comparison.ts";
import { noSilentFirstRule } from "./rules/no-silent-first.ts";
import { noStateGuardRule } from "./rules/no-state-guard.ts";
import { noTextKeyRule } from "./rules/no-text-key.ts";
import { noWaitForSlowestRule } from "./rules/no-wait-for-slowest.ts";
import { onePathReaderRule } from "./rules/one-path-reader.ts";
import { pairedLayoutCleanupRule } from "./rules/paired-layout-cleanup.ts";
import { reducerReadsStateRule } from "./rules/reducer-reads-state.ts";
import { stateOwnerRule } from "./rules/state-owner.ts";
import { staticImportSourceRule } from "./rules/static-import-source.ts";
import { storageListenerReadsRule } from "./rules/storage-listener-reads.ts";
import { storedTimeBoundedRule } from "./rules/stored-time-bounded.ts";
import { timerNamesEventRule } from "./rules/timer-names-event.ts";
import { traversalMarksItselfRule } from "./rules/traversal-marks-itself.ts";
import { waitingShowsRule } from "./rules/waiting-shows.ts";

export default eslintCompatPlugin({
  meta: { name: "threadsift" },
  rules: {
    "blocked-says-why": blockedSaysWhyRule,
    "code-in-pre": codeInPreRule,
    "counted-text": countedTextRule,
    "focus-after-await": focusAfterAwaitRule,
    "focus-place": focusPlaceRule,
    "id-reference": idReferenceRule,
    "interface-text": interfaceTextRule,
    "key-handler": keyHandlerRule,
    "age-has-a-floor": ageHasAFloorRule,
    "answer-before-change": answerBeforeChangeRule,
    "browser-storage": browserStorageRule,
    "cleanup-keeps-dom": cleanupKeepsDomRule,
    "close-is-not-a-visit": closeIsNotAVisitRule,
    "deferred-compared": deferredComparedRule,
    "error-boundary-recovers": errorBoundaryRecoversRule,
    "exclusive-flags": exclusiveFlagsRule,
    "initial-only-read": initialOnlyReadRule,
    "in-page-link": inPageLinkRule,
    "input-typing-help": inputTypingHelpRule,
    "interval-pauses-hidden": intervalPausesHiddenRule,
    "layer-imports": layerImportsRule,
    "list-markup": listMarkupRule,
    "live-region": liveRegionRule,
    "native-refusal": nativeRefusalRule,
    "leaving-expires": leavingExpiresRule,
    "locked-while-sending": lockedWhileSendingRule,
    "modal-aware-keys": modalAwareKeysRule,
    "module-suspense": moduleSuspenseRule,
    "no-absent-match": noAbsentMatchRule,
    "no-await-before-rethrow": noAwaitBeforeRethrowRule,
    "no-clock-in-render": noClockInRenderRule,
    "no-collapsed-union": noCollapsedUnionRule,
    "no-comments": noCommentsRule,
    "no-hover-title": noHoverTitleRule,
    "no-effect-fan-out": noEffectFanOutRule,
    "no-exact-scroll": noExactScrollRule,
    "no-invented-fields": noInventedFieldsRule,
    "no-item-insert": noItemInsertRule,
    "no-lagging-state-ref": noLaggingStateRefRule,
    "no-restricted-import-types": noRestrictedImportTypesRule,
    "no-round-to-limit": noRoundToLimitRule,
    "no-server-value-import": noServerValueImportRule,
    "no-text-comparison": noTextComparisonRule,
    "no-silent-first": noSilentFirstRule,
    "no-state-guard": noStateGuardRule,
    "no-text-key": noTextKeyRule,
    "no-wait-for-slowest": noWaitForSlowestRule,
    "one-path-reader": onePathReaderRule,
    "paired-layout-cleanup": pairedLayoutCleanupRule,
    "reducer-reads-state": reducerReadsStateRule,
    "state-owner": stateOwnerRule,
    "static-import-source": staticImportSourceRule,
    "storage-listener-reads": storageListenerReadsRule,
    "stored-time-bounded": storedTimeBoundedRule,
    "timer-names-event": timerNamesEventRule,
    "traversal-marks-itself": traversalMarksItselfRule,
    "waiting-shows": waitingShowsRule,
  },
});
