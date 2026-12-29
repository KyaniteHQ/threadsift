import type { OpenAPIHono } from "@hono/zod-openapi";

import type { Ports } from "../core/kernel/ports.ts";
import type { LogRecovery } from "../features/access/core/log-recovery.ts";
import { registerAccessRoutes } from "../features/access/http/access-routes.ts";
import { registerLookRoutes } from "../features/access/http/look-routes.ts";
import { registerAiRoutes } from "../features/ai/http/ai-routes.ts";
import { registerAiTaskRoutes } from "../features/ai/http/ai-task-routes.ts";
import { registerBotInstallRoutes } from "../features/ai/http/bot-install-routes.ts";
import { registerGrokBotRoutes } from "../features/ai/http/grok-bot-routes.ts";
import { registerOpenRouterRoutes } from "../features/ai/http/openrouter-routes.ts";
import { registerDailyCopyRoute } from "../features/backup/http/daily-copy-route.ts";
import { registerExportRoutes } from "../features/backup/http/export-routes.ts";
import { registerRestoreRoutes } from "../features/backup/http/restore-routes.ts";
import { registerDigestRetryRoute } from "../features/digest/http/digest-retry-route.ts";
import { registerGithubRoutes } from "../features/github/http/github-routes.ts";
import { registerDeleteItemRoute } from "../features/item/http/delete-item-route.ts";
import { registerFileRoutes } from "../features/item/http/file-routes.ts";
import { registerGuardedDeleteRoute } from "../features/item/http/guarded-delete-route.ts";
import { registerHighlightRoutes } from "../features/item/http/highlight-routes.ts";
import { registerItemDetailRoute } from "../features/item/http/item-detail-route.ts";
import { registerItemRoutes } from "../features/item/http/item-routes.ts";
import { registerNoteRoutes } from "../features/item/http/note-routes.ts";
import { registerReadMarkRoute } from "../features/item/http/read-mark-route.ts";
import { registerReadingProgressRoute } from "../features/item/http/reading-progress-route.ts";
import { registerShelfRoutes } from "../features/item/http/shelf-routes.ts";
import { registerBatchRoutes } from "../features/paste/http/batch-routes.ts";
import { registerBookmarkWindowRoute } from "../features/paste/http/bookmark-window-route.ts";
import { registerImportRoute } from "../features/paste/http/import-route.ts";
import { registerSaveRoute } from "../features/paste/http/save-route.ts";
import { registerShareRoutes } from "../features/paste/http/share-routes.ts";
import { registerRedditAccountRoutes } from "../features/reddit/http/reddit-account-routes.ts";
import { registerRedditRoutes } from "../features/reddit/http/reddit-routes.ts";
import { registerVaultRoutes } from "../features/vault/http/vault-routes.ts";
import { registerLogRoute } from "../features/wiki/http/log-route.ts";
import { registerProposalRoutes } from "../features/wiki/http/proposal-routes.ts";
import { registerTopicIndexRoute } from "../features/wiki/http/topic-index-route.ts";
import { registerTopicRoutes } from "../features/wiki/http/topic-routes.ts";
import { registerXApiRoutes } from "../features/x/http/x-api-routes.ts";
import { registerXIntakeRoute } from "../features/x/http/x-intake-route.ts";
import { registerXRoutes } from "../features/x/http/x-routes.ts";

export function registerRoutes(
  app: OpenAPIHono,
  ports: Ports,
  logRecovery: LogRecovery | null,
): void {
  registerAccessRoutes(app, ports, logRecovery);

  for (const register of [
    registerLookRoutes,
    registerSaveRoute,
    registerDigestRetryRoute,
    registerItemRoutes,
    registerReadingProgressRoute,
    registerReadMarkRoute,
    registerShelfRoutes,
    registerItemDetailRoute,
    registerHighlightRoutes,
    registerNoteRoutes,
    registerBatchRoutes,
    registerBookmarkWindowRoute,
    registerImportRoute,
    registerDeleteItemRoute,
    registerGuardedDeleteRoute,
    registerExportRoutes,
    registerDailyCopyRoute,
    registerLogRoute,
    registerProposalRoutes,
    registerRestoreRoutes,
    registerTopicIndexRoute,
    registerTopicRoutes,
    registerFileRoutes,
    registerAiRoutes,
    registerVaultRoutes,
    registerOpenRouterRoutes,
    registerGithubRoutes,
    registerXIntakeRoute,
    registerAiTaskRoutes,
    registerGrokBotRoutes,
    registerBotInstallRoutes,
    registerRedditRoutes,
    registerRedditAccountRoutes,
    registerXRoutes,
    registerXApiRoutes,
    registerShareRoutes,
  ]) {
    register(app, ports);
  }
}
