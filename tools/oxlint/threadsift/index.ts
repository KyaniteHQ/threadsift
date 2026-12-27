import { eslintCompatPlugin } from "@oxlint/plugins";

import { abortCheckedRule } from "./rules/abort-checked.ts";
import { ageHasAFloorRule } from "./rules/age-has-a-floor.ts";
import { answerHeadersRule } from "./rules/answer-headers.ts";
import { blockedSaysWhyRule } from "./rules/blocked-says-why.ts";
import { boundEncryptionRule } from "./rules/bound-encryption.ts";
import { boundedWaitsRule } from "./rules/bounded-waits.ts";
import { browserStorageRule } from "./rules/browser-storage.ts";
import { cacheHeadersRule } from "./rules/cache-headers.ts";
import { caughtErrorReadRule } from "./rules/caught-error-read.ts";
import { codeInPreRule } from "./rules/code-in-pre.ts";
import { countedTextRule } from "./rules/counted-text.ts";
import { elapsedClockRule } from "./rules/elapsed-clock.ts";
import { errorBoundaryRecoversRule } from "./rules/error-boundary-recovers.ts";
import { focusAfterAwaitRule } from "./rules/focus-after-await.ts";
import { focusPlaceRule } from "./rules/focus-place.ts";
import { idReferenceRule } from "./rules/id-reference.ts";
import { inPageLinkRule } from "./rules/in-page-link.ts";
import { inputTypingHelpRule } from "./rules/input-typing-help.ts";
import { interfaceTextRule } from "./rules/interface-text.ts";
import { intervalPausesHiddenRule } from "./rules/interval-pauses-hidden.ts";
import { keptPromiseRule } from "./rules/kept-promise.ts";
import { keyHandlerRule } from "./rules/key-handler.ts";
import { layerImportsRule } from "./rules/layer-imports.ts";
import { leavingExpiresRule } from "./rules/leaving-expires.ts";
import { listMarkupRule } from "./rules/list-markup.ts";
import { literalReplacementRule } from "./rules/literal-replacement.ts";
import { liveRegionRule } from "./rules/live-region.ts";
import { lockedWhileSendingRule } from "./rules/locked-while-sending.ts";
import { loopOverPagesRule } from "./rules/loop-over-pages.ts";
import { modalAwareKeysRule } from "./rules/modal-aware-keys.ts";
import { moduleSuspenseRule } from "./rules/module-suspense.ts";
import { nativeRefusalRule } from "./rules/native-refusal.ts";
import { noAwaitBeforeRethrowRule } from "./rules/no-await-before-rethrow.ts";
import { noClockInRenderRule } from "./rules/no-clock-in-render.ts";
import { noCommentsRule } from "./rules/no-comments.ts";
import { noEffectFanOutRule } from "./rules/no-effect-fan-out.ts";
import { noExactScrollRule } from "./rules/no-exact-scroll.ts";
import { noHoverTitleRule } from "./rules/no-hover-title.ts";
import { noItemInsertRule } from "./rules/no-item-insert.ts";
import { noLaggingStateRefRule } from "./rules/no-lagging-state-ref.ts";
import { noModuleStateRule } from "./rules/no-module-state.ts";
import { noRestrictedImportTypesRule } from "./rules/no-restricted-import-types.ts";
import { noServerValueImportRule } from "./rules/no-server-value-import.ts";
import { noTextComparisonRule } from "./rules/no-text-comparison.ts";
import { noTextKeyRule } from "./rules/no-text-key.ts";
import { onePathReaderRule } from "./rules/one-path-reader.ts";
import { oneSidedAgeRule } from "./rules/one-sided-age.ts";
import { outsideTextRule } from "./rules/outside-text.ts";
import { pairedLayoutCleanupRule } from "./rules/paired-layout-cleanup.ts";
import { playwrightLocatorRule } from "./rules/playwright-locator.ts";
import { playwrightMeasureRule } from "./rules/playwright-measure.ts";
import { playwrightStepOrderRule } from "./rules/playwright-step-order.ts";
import { safeListenersRule } from "./rules/safe-listeners.ts";
import { scanInLoopRule } from "./rules/scan-in-loop.ts";
import { stateOwnerRule } from "./rules/state-owner.ts";
import { staticImportSourceRule } from "./rules/static-import-source.ts";
import { stoppableWaitsRule } from "./rules/stoppable-waits.ts";
import { testCleanupRule } from "./rules/test-cleanup.ts";
import { testClockRule } from "./rules/test-clock.ts";
import { testProofRule } from "./rules/test-proof.ts";
import { testWaitRule } from "./rules/test-wait.ts";
import { traversalMarksItselfRule } from "./rules/traversal-marks-itself.ts";
import { wholeStreamRule } from "./rules/whole-stream.ts";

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
    "cache-headers": cacheHeadersRule,
    "caught-error-read": caughtErrorReadRule,
    "code-in-pre": codeInPreRule,
    "counted-text": countedTextRule,
    "elapsed-clock": elapsedClockRule,
    "error-boundary-recovers": errorBoundaryRecoversRule,
    "focus-after-await": focusAfterAwaitRule,
    "focus-place": focusPlaceRule,
    "id-reference": idReferenceRule,
    "in-page-link": inPageLinkRule,
    "input-typing-help": inputTypingHelpRule,
    "interface-text": interfaceTextRule,
    "interval-pauses-hidden": intervalPausesHiddenRule,
    "kept-promise": keptPromiseRule,
    "key-handler": keyHandlerRule,
    "layer-imports": layerImportsRule,
    "leaving-expires": leavingExpiresRule,
    "list-markup": listMarkupRule,
    "literal-replacement": literalReplacementRule,
    "live-region": liveRegionRule,
    "locked-while-sending": lockedWhileSendingRule,
    "loop-over-pages": loopOverPagesRule,
    "modal-aware-keys": modalAwareKeysRule,
    "module-suspense": moduleSuspenseRule,
    "native-refusal": nativeRefusalRule,
    "no-await-before-rethrow": noAwaitBeforeRethrowRule,
    "no-clock-in-render": noClockInRenderRule,
    "no-comments": noCommentsRule,
    "no-effect-fan-out": noEffectFanOutRule,
    "no-exact-scroll": noExactScrollRule,
    "no-hover-title": noHoverTitleRule,
    "no-item-insert": noItemInsertRule,
    "no-lagging-state-ref": noLaggingStateRefRule,
    "no-module-state": noModuleStateRule,
    "no-restricted-import-types": noRestrictedImportTypesRule,
    "no-server-value-import": noServerValueImportRule,
    "no-text-comparison": noTextComparisonRule,
    "no-text-key": noTextKeyRule,
    "one-path-reader": onePathReaderRule,
    "one-sided-age": oneSidedAgeRule,
    "outside-text": outsideTextRule,
    "paired-layout-cleanup": pairedLayoutCleanupRule,
    "playwright-locator": playwrightLocatorRule,
    "playwright-measure": playwrightMeasureRule,
    "playwright-step-order": playwrightStepOrderRule,
    "safe-listeners": safeListenersRule,
    "scan-in-loop": scanInLoopRule,
    "state-owner": stateOwnerRule,
    "static-import-source": staticImportSourceRule,
    "stoppable-waits": stoppableWaitsRule,
    "test-cleanup": testCleanupRule,
    "test-clock": testClockRule,
    "test-proof": testProofRule,
    "test-wait": testWaitRule,
    "traversal-marks-itself": traversalMarksItselfRule,
    "whole-stream": wholeStreamRule,
  },
});
