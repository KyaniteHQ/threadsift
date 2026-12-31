import type { OpenAPIHono } from "@hono/zod-openapi";

import type { Ports } from "../core/kernel/ports.ts";
import type { LogRecovery } from "../features/access/core/log-recovery.ts";
import { registerAccessRoutes } from "../features/access/http/access-routes.ts";
import { registerLookRoutes } from "../features/access/http/look-routes.ts";
import { registerPasskeyRoutes } from "../features/access/http/passkey-routes.ts";
import { registerAiRoutes } from "../features/ai/http/ai-routes.ts";
import { registerAiTaskRoutes } from "../features/ai/http/ai-task-routes.ts";
import { registerBotInstallRoutes } from "../features/ai/http/bot-install-routes.ts";
import { registerGrokBotRoutes } from "../features/ai/http/grok-bot-routes.ts";
import { registerDailyCopyRoute } from "../features/backup/http/daily-copy-route.ts";
import { registerExportRoutes } from "../features/backup/http/export-routes.ts";
import { registerRestoreRoutes } from "../features/backup/http/restore-routes.ts";
import { registerCorrectionRoute } from "../features/catalog/http/correction-route.ts";
import { registerTidyingRoutes } from "../features/catalog/http/tidying-routes.ts";
import { registerTopicListRoute } from "../features/catalog/http/topic-list-route.ts";
import { registerDigestRetryRoute } from "../features/digest/http/digest-retry-route.ts";
import { registerGithubRoutes } from "../features/github/http/github-routes.ts";
import { registerDeleteItemRoute } from "../features/item/http/delete-item-route.ts";
import { registerFileRoutes } from "../features/item/http/file-routes.ts";
import { registerGuardedDeleteRoute } from "../features/item/http/guarded-delete-route.ts";
import { registerHighlightRoutes } from "../features/item/http/highlight-routes.ts";
import { registerItemDetailRoute } from "../features/item/http/item-detail-route.ts";
import { registerItemRoutes } from "../features/item/http/item-routes.ts";
import { registerNoteRoutes } from "../features/item/http/note-routes.ts";
import { registerOpenItemRoute } from "../features/item/http/open-item-route.ts";
import { registerPastedTextRoutes } from "../features/item/http/pasted-text-routes.ts";
import { registerTextReplacementRoute } from "../features/item/http/text-replacement-route.ts";
import { registerBatchRoutes } from "../features/paste/http/batch-routes.ts";
import { registerBookmarkWindowRoute } from "../features/paste/http/bookmark-window-route.ts";
import { registerImportRoute } from "../features/paste/http/import-route.ts";
import { registerSaveRoute } from "../features/paste/http/save-route.ts";
import { registerShareRoutes } from "../features/paste/http/share-routes.ts";
import { registerWaitingRoutes } from "../features/paste/http/waiting-routes.ts";
import { registerXApiRoutes } from "../features/x/http/x-api-routes.ts";
import { registerXIntakeRoute } from "../features/x/http/x-intake-route.ts";
import { registerXRoutes } from "../features/x/http/x-routes.ts";
import { registerBrowserReportRoute } from "./browser-reports.ts";

export function registerRoutes(
  app: OpenAPIHono,
  ports: Ports,
  logRecovery: LogRecovery | null,
): void {
  registerAccessRoutes(app, ports, logRecovery);

  for (const register of [
    registerLookRoutes,
    registerPasskeyRoutes,
    registerSaveRoute,
    registerDigestRetryRoute,
    registerItemRoutes,
    registerOpenItemRoute,
    registerItemDetailRoute,
    registerHighlightRoutes,
    registerNoteRoutes,
    registerPastedTextRoutes,
    registerTextReplacementRoute,
    registerBatchRoutes,
    registerBookmarkWindowRoute,
    registerImportRoute,
    registerWaitingRoutes,
    registerDeleteItemRoute,
    registerGuardedDeleteRoute,
    registerExportRoutes,
    registerDailyCopyRoute,
    registerRestoreRoutes,
    registerTopicListRoute,
    registerTidyingRoutes,
    registerCorrectionRoute,
    registerFileRoutes,
    registerAiRoutes,
    registerGithubRoutes,
    registerXIntakeRoute,
    registerAiTaskRoutes,
    registerGrokBotRoutes,
    registerBotInstallRoutes,
    registerXRoutes,
    registerXApiRoutes,
    registerShareRoutes,
    registerBrowserReportRoute,
  ]) {
    register(app, ports);
  }
}
