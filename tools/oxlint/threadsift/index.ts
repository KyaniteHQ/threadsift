import { eslintCompatPlugin } from "@oxlint/plugins";

import { abortCheckedRule } from "./rules/abort-checked.ts";
import { ageHasAFloorRule } from "./rules/age-has-a-floor.ts";
import { answerHeadersRule } from "./rules/answer-headers.ts";
import { blockedSaysWhyRule } from "./rules/blocked-says-why.ts";
import { boundEncryptionRule } from "./rules/bound-encryption.ts";
import { boundedWaitsRule } from "./rules/bounded-waits.ts";
import { browserStorageRule } from "./rules/browser-storage.ts";
import { busyButtonRule } from "./rules/busy-button.ts";
import { cacheHeadersRule } from "./rules/cache-headers.ts";
import { canonicalNumberRule } from "./rules/canonical-number.ts";
import { caughtErrorReadRule } from "./rules/caught-error-read.ts";
import { checkedReadyRule } from "./rules/checked-ready.ts";
import { clearedResultRule } from "./rules/cleared-result.ts";
import { codeInPreRule } from "./rules/code-in-pre.ts";
import { countedTextRule } from "./rules/counted-text.ts";
import { elapsedClockRule } from "./rules/elapsed-clock.ts";
import { errorBoundaryRecoversRule } from "./rules/error-boundary-recovers.ts";
import { extensionWaitsRule } from "./rules/extension-waits.ts";
import { fetchDeadlineRule } from "./rules/fetch-deadline.ts";
import { finishReasonRule } from "./rules/finish-reason.ts";
import { focusAfterAwaitRule } from "./rules/focus-after-await.ts";
import { focusPlaceRule } from "./rules/focus-place.ts";
import { followedMediaQueryRule } from "./rules/followed-media-query.ts";
import { followedStorageRule } from "./rules/followed-storage.ts";
import { frozenOutsideValueRule } from "./rules/frozen-outside-value.ts";
import { goneSubjectRule } from "./rules/gone-subject.ts";
import { hiddenErrorRule } from "./rules/hidden-error.ts";
import { idReferenceRule } from "./rules/id-reference.ts";
import { inPageLinkRule } from "./rules/in-page-link.ts";
import { inputTypingHelpRule } from "./rules/input-typing-help.ts";
import { interfaceTextRule } from "./rules/interface-text.ts";
import { intervalPausesHiddenRule } from "./rules/interval-pauses-hidden.ts";
import { keptAnswerRule } from "./rules/kept-answer.ts";
import { keptImportRule } from "./rules/kept-import.ts";
import { keptPromiseRule } from "./rules/kept-promise.ts";
import { keyHandlerRule } from "./rules/key-handler.ts";
import { lateAnswerRule } from "./rules/late-answer.ts";
import { lateNavigationRule } from "./rules/late-navigation.ts";
import { layerImportsRule } from "./rules/layer-imports.ts";
import { lazyEntryRule } from "./rules/lazy-entry.ts";
import { leavingExpiresRule } from "./rules/leaving-expires.ts";
import { listMarkupRule } from "./rules/list-markup.ts";
import { listedFileDeletesRule } from "./rules/listed-file-deletes.ts";
import { literalReplacementRule } from "./rules/literal-replacement.ts";
import { liveRegionRule } from "./rules/live-region.ts";
import { lockedWhileSendingRule } from "./rules/locked-while-sending.ts";
import { loopOverPagesRule } from "./rules/loop-over-pages.ts";
import { loopbackServerRule } from "./rules/loopback-server.ts";
import { modalAwareKeysRule } from "./rules/modal-aware-keys.ts";
import { moduleSuspenseRule } from "./rules/module-suspense.ts";
import { namedFieldRule } from "./rules/named-field.ts";
import { nativeRefusalRule } from "./rules/native-refusal.ts";
import { noAwaitBeforeRethrowRule } from "./rules/no-await-before-rethrow.ts";
import { noClockInRenderRule } from "./rules/no-clock-in-render.ts";
import { noCommentsRule } from "./rules/no-comments.ts";
import { noEffectFanOutRule } from "./rules/no-effect-fan-out.ts";
import { noExactScrollRule } from "./rules/no-exact-scroll.ts";
import { noHandCaseFoldRule } from "./rules/no-hand-case-fold.ts";
import { noHoverTitleRule } from "./rules/no-hover-title.ts";
import { noItemInsertRule } from "./rules/no-item-insert.ts";
import { noLaggingStateRefRule } from "./rules/no-lagging-state-ref.ts";
import { noModuleStateRule } from "./rules/no-module-state.ts";
import { noOverlappingIntervalRule } from "./rules/no-overlapping-interval.ts";
import { noRestrictedImportTypesRule } from "./rules/no-restricted-import-types.ts";
import { noRoutePatternRule } from "./rules/no-route-pattern.ts";
import { noServerValueImportRule } from "./rules/no-server-value-import.ts";
import { noSqlExclusionListRule } from "./rules/no-sql-exclusion-list.ts";
import { noTextComparisonRule } from "./rules/no-text-comparison.ts";
import { noTextKeyRule } from "./rules/no-text-key.ts";
import { onePassFillRule } from "./rules/one-pass-fill.ts";
import { onePathReaderRule } from "./rules/one-path-reader.ts";
import { oneSidedAgeRule } from "./rules/one-sided-age.ts";
import { outsideTextRule } from "./rules/outside-text.ts";
import { pageStateAnswersRule } from "./rules/page-state-answers.ts";
import { pairedLayoutCleanupRule } from "./rules/paired-layout-cleanup.ts";
import { pickedAnswerFieldsRule } from "./rules/picked-answer-fields.ts";
import { playwrightLocatorRule } from "./rules/playwright-locator.ts";
import { playwrightMeasureRule } from "./rules/playwright-measure.ts";
import { playwrightStepOrderRule } from "./rules/playwright-step-order.ts";
import { pureUpdaterRule } from "./rules/pure-updater.ts";
import { racedTimerRule } from "./rules/raced-timer.ts";
import { regexLettersRule } from "./rules/regex-letters.ts";
import { retryAfterReaderRule } from "./rules/retry-after-reader.ts";
import { roundedSqlCastRule } from "./rules/rounded-sql-cast.ts";
import { safeListenersRule } from "./rules/safe-listeners.ts";
import { scanInLoopRule } from "./rules/scan-in-loop.ts";
import { serviceLimitRule } from "./rules/service-limit.ts";
import { settledQuestionRule } from "./rules/settled-question.ts";
import { singleFlightRule } from "./rules/single-flight.ts";
import { stablePagePartsRule } from "./rules/stable-page-parts.ts";
import { stateOwnerRule } from "./rules/state-owner.ts";
import { statedGenerationRule } from "./rules/stated-generation.ts";
import { staticImportSourceRule } from "./rules/static-import-source.ts";
import { stopIsFinalRule } from "./rules/stop-is-final.ts";
import { stoppableWaitsRule } from "./rules/stoppable-waits.ts";
import { testCleanupRule } from "./rules/test-cleanup.ts";
import { testClockRule } from "./rules/test-clock.ts";
import { testProofRule } from "./rules/test-proof.ts";
import { testWaitRule } from "./rules/test-wait.ts";
import { ticketedStateRule } from "./rules/ticketed-state.ts";
import { toldStorageRule } from "./rules/told-storage.ts";
import { toolAnswerTextRule } from "./rules/tool-answer-text.ts";
import { toolCleanupRule } from "./rules/tool-cleanup.ts";
import { toolDeadlinesRule } from "./rules/tool-deadlines.ts";
import { toolResultsRule } from "./rules/tool-results.ts";
import { traversalMarksItselfRule } from "./rules/traversal-marks-itself.ts";
import { typedJsonExtractRule } from "./rules/typed-json-extract.ts";
import { wholeAnswerRule } from "./rules/whole-answer.ts";
import { wholeStreamRule } from "./rules/whole-stream.ts";
import { writeThenAwaitRule } from "./rules/write-then-await.ts";

export default eslintCompatPlugin({
  meta: { name: "threadsift" },
  rules: {
    "abort-checked": abortCheckedRule,
    "age-has-a-floor": ageHasAFloorRule,
    "answer-headers": answerHeadersRule,
    "blocked-says-why": blockedSaysWhyRule,
    "bound-encryption": boundEncryptionRule,
    "bounded-waits": boundedWaitsRule,
    "browser-storage": browserStorageRule,
    "busy-button": busyButtonRule,
    "canonical-number": canonicalNumberRule,
    "cache-headers": cacheHeadersRule,
    "caught-error-read": caughtErrorReadRule,
    "checked-ready": checkedReadyRule,
    "cleared-result": clearedResultRule,
    "code-in-pre": codeInPreRule,
    "counted-text": countedTextRule,
    "elapsed-clock": elapsedClockRule,
    "error-boundary-recovers": errorBoundaryRecoversRule,
    "extension-waits": extensionWaitsRule,
    "fetch-deadline": fetchDeadlineRule,
    "finish-reason": finishReasonRule,
    "focus-after-await": focusAfterAwaitRule,
    "focus-place": focusPlaceRule,
    "followed-media-query": followedMediaQueryRule,
    "followed-storage": followedStorageRule,
    "frozen-outside-value": frozenOutsideValueRule,
    "gone-subject": goneSubjectRule,
    "hidden-error": hiddenErrorRule,
    "id-reference": idReferenceRule,
    "in-page-link": inPageLinkRule,
    "input-typing-help": inputTypingHelpRule,
    "interface-text": interfaceTextRule,
    "interval-pauses-hidden": intervalPausesHiddenRule,
    "kept-answer": keptAnswerRule,
    "kept-import": keptImportRule,
    "kept-promise": keptPromiseRule,
    "key-handler": keyHandlerRule,
    "late-answer": lateAnswerRule,
    "late-navigation": lateNavigationRule,
    "layer-imports": layerImportsRule,
    "lazy-entry": lazyEntryRule,
    "leaving-expires": leavingExpiresRule,
    "list-markup": listMarkupRule,
    "listed-file-deletes": listedFileDeletesRule,
    "literal-replacement": literalReplacementRule,
    "live-region": liveRegionRule,
    "locked-while-sending": lockedWhileSendingRule,
    "loop-over-pages": loopOverPagesRule,
    "loopback-server": loopbackServerRule,
    "modal-aware-keys": modalAwareKeysRule,
    "module-suspense": moduleSuspenseRule,
    "named-field": namedFieldRule,
    "native-refusal": nativeRefusalRule,
    "no-await-before-rethrow": noAwaitBeforeRethrowRule,
    "no-clock-in-render": noClockInRenderRule,
    "no-comments": noCommentsRule,
    "no-effect-fan-out": noEffectFanOutRule,
    "no-exact-scroll": noExactScrollRule,
    "no-hand-case-fold": noHandCaseFoldRule,
    "no-hover-title": noHoverTitleRule,
    "no-item-insert": noItemInsertRule,
    "no-lagging-state-ref": noLaggingStateRefRule,
    "no-module-state": noModuleStateRule,
    "no-overlapping-interval": noOverlappingIntervalRule,
    "no-restricted-import-types": noRestrictedImportTypesRule,
    "no-route-pattern": noRoutePatternRule,
    "no-server-value-import": noServerValueImportRule,
    "no-sql-exclusion-list": noSqlExclusionListRule,
    "no-text-comparison": noTextComparisonRule,
    "no-text-key": noTextKeyRule,
    "one-pass-fill": onePassFillRule,
    "one-path-reader": onePathReaderRule,
    "one-sided-age": oneSidedAgeRule,
    "outside-text": outsideTextRule,
    "page-state-answers": pageStateAnswersRule,
    "paired-layout-cleanup": pairedLayoutCleanupRule,
    "picked-answer-fields": pickedAnswerFieldsRule,
    "playwright-locator": playwrightLocatorRule,
    "playwright-measure": playwrightMeasureRule,
    "playwright-step-order": playwrightStepOrderRule,
    "pure-updater": pureUpdaterRule,
    "raced-timer": racedTimerRule,
    "regex-letters": regexLettersRule,
    "retry-after-reader": retryAfterReaderRule,
    "rounded-sql-cast": roundedSqlCastRule,
    "safe-listeners": safeListenersRule,
    "scan-in-loop": scanInLoopRule,
    "service-limit": serviceLimitRule,
    "settled-question": settledQuestionRule,
    "single-flight": singleFlightRule,
    "stable-page-parts": stablePagePartsRule,
    "state-owner": stateOwnerRule,
    "stated-generation": statedGenerationRule,
    "static-import-source": staticImportSourceRule,
    "stop-is-final": stopIsFinalRule,
    "stoppable-waits": stoppableWaitsRule,
    "test-cleanup": testCleanupRule,
    "test-clock": testClockRule,
    "test-proof": testProofRule,
    "test-wait": testWaitRule,
    "ticketed-state": ticketedStateRule,
    "told-storage": toldStorageRule,
    "tool-answer-text": toolAnswerTextRule,
    "tool-cleanup": toolCleanupRule,
    "tool-deadlines": toolDeadlinesRule,
    "tool-results": toolResultsRule,
    "traversal-marks-itself": traversalMarksItselfRule,
    "typed-json-extract": typedJsonExtractRule,
    "whole-answer": wholeAnswerRule,
    "whole-stream": wholeStreamRule,
    "write-then-await": writeThenAwaitRule,
  },
});
