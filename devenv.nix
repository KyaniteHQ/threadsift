{
  pkgs,
  inputs,
  lib,
  config,
  ...
}:

let
  nodeTools = [
    config.languages.javascript.package
    pkgs.corepack
  ];
  testTools = [
    pkgs.python3
    pkgs.curl
    (lib.getBin pkgs.util-linux)
  ];
  withNode = pkgs.writeShellScript "with-node" ''PATH=${lib.makeBinPath nodeTools}:$PATH exec "$@"'';
  bin = cmd: "${withNode} ./node_modules/.bin/${cmd}";
  smokeLabel = "io.threadsift.smoke=true";
  checkoutEnv = ''
    slot=$(printf %s "$DEVENV_ROOT" | sha256sum | cut -c1-12)
    export THREADSIFT_IMAGE=localhost/threadsift:smoke-$slot
    export THREADSIFT_SMOKE_PORT=$((20000 + 0x$slot % 10000))
  '';
  containerBuild = ''
    set -euo pipefail
    ${checkoutEnv}
    tools/image-build.sh "$THREADSIFT_IMAGE" ${smokeLabel}
    podman image prune --force --filter label=${smokeLabel} > /dev/null || echo "podman image prune failed" >&2
  '';
  playwright = env: project: ''
    ${checkoutEnv}
    ${env} pnpm exec playwright test --project=${project}
  '';
  port = name: toString config.processes.${name}.ports.http.value;
  browsers = pkgs.playwright-driver.browsers.override {
    withFirefox = false;
    withWebkit = false;
  };
  checkedScript =
    name: runtimeInputs: vars:
    pkgs.writeTextFile {
      name = "threadsift-${name}";
      executable = true;
      text = ''
        #!${pkgs.runtimeShell}
        export PATH=${lib.makeBinPath runtimeInputs}''${PATH:+:$PATH}
        ${lib.toShellVars vars}
        ${lib.removePrefix "#!/usr/bin/env bash\n" (builtins.readFile ./tools/git-hooks/${name}.sh)}
      '';
      checkPhase = ''
        ${pkgs.stdenv.shellDryRun} "$target"
        ${lib.getExe pkgs.shellcheck-minimal} "$target"
      '';
    };
  preCommitHook =
    checkedScript "pre-commit"
      [
        config.git-hooks.package
        config.git-hooks.gitPackage
      ]
      { THREADSIFT_HOOKS_CONFIG = config.git-hooks.configFile; };
  prePushHook = checkedScript "pre-push" (
    nodeTools
    ++ [
      config.git-hooks.gitPackage
      pkgs.coreutils
    ]
  ) { };
  installHooks = checkedScript "install-hooks" [
    config.git-hooks.gitPackage
    pkgs.coreutils
    pkgs.gnugrep
  ] { };
in
{
  languages.javascript = {
    enable = true;
    package = inputs.nodepkgs.legacyPackages.${pkgs.stdenv.hostPlatform.system}.nodejs_26;
  };

  env = {
    CONTAINERS_STORAGE_CONF = (pkgs.formats.toml { }).generate "storage.conf" { storage = { }; };
    PLAYWRIGHT_BROWSERS_PATH = "${browsers}";
  };

  packages = [
    pkgs.corepack
    pkgs.jq
    pkgs.podman
    browsers
  ]
  ++ testTools;

  scripts.worker-local = {
    description = "Apply the D1 migrations and start wrangler dev --local: worker-local <state dir> <port> [wrangler dev flags]";
    exec = ''exec "$DEVENV_ROOT/tools/worker-local.sh" "$@"'';
  };

  processes = {
    server = {
      ports.http.allocate = 8080;
      exec = "PORT=${port "server"} DATA_DIR=.data node src/targets/node/index.ts";
    };
    web = {
      ports.http.allocate = 5173;
      exec = "THREADSIFT_API_URL=http://127.0.0.1:${port "server"} vite --port ${port "web"} --strictPort";
    };
    worker = {
      ports.http.allocate = 8787;
      ports.inspector.allocate = 9229;
      after = [ "web:build" ];
      exec = "worker-local .wrangler/state ${port "worker"} --inspector-port ${toString config.processes.worker.ports.inspector.value}";
    };
  };

  git-hooks.hooks = {
    oxlint-pre-commit = {
      enable = true;
      entry = bin "oxlint --fix --format=agent --no-error-on-unmatched-pattern";
      files = "\\.[cm]?[jt]sx?$";
      require_serial = true;
      stages = [ "manual" ];
    };
    oxfmt-pre-commit = {
      enable = true;
      entry = bin "oxfmt --no-error-on-unmatched-pattern";
      types = [ "text" ];
      stages = [ "manual" ];
    };
  };

  tasks = {
    "hooks:install" = {
      after = [ "devenv:git-hooks:install" ];
      before = [ "devenv:enterShell" ];
      exec = "${installHooks} ${preCommitHook} ${prePushHook}";
    };
    "ci:install" = {
      exec = "pnpm install --frozen-lockfile";
    };
    "ci:check" = {
      after = [ "ci:install" ];
      exec = "pnpm run check";
    };
    "ci:test" = {
      after = [ "ci:install" ];
      exec = "pnpm test";
    };
    "extension:package" = {
      after = [ "ci:install" ];
      showOutput = true;
      exec = "pnpm run package:extension";
    };
    "web:build" = {
      after = [ "ci:install" ];
      exec = "pnpm run build";
    };
    "ci:build" = {
      after = [
        "ci:install"
        "web:build"
      ];
      exec = "pnpm run build:worker";
    };
    "ci:audit" = {
      after = [ "ci:install" ];
      exec = "pnpm audit --prod --audit-level high";
    };
    "design:check" = {
      after = [ "ci:install" ];
      showOutput = true;
      exec = ''
        set -e
        .claude/skills/impeccable/scripts/impeccable detect ''${GITHUB_ACTIONS:+--github} web
        pnpm run check:faces
      '';
    };
    "ci:gate" = {
      after = [
        "ci:check"
        "ci:test"
        "ci:build"
        "ci:audit"
        "design:check"
        "extension:package"
      ];
    };
    "container:build" = {
      exec = containerBuild;
    };
    "image:build" = {
      exec = "tools/image-build.sh localhost/threadsift:publish";
    };
    "live:image" = {
      exec = ''
        : "''${CLAUDE_CODE_OAUTH_TOKEN:?run claude setup-token and set the token it prints, from the secret store of the owner locally and from a secret of the post-merge environment in CI}"
        ${containerBuild}
      '';
    };
    "smoke:worker" = {
      after = [ "web:build" ];
      exec = playwright "THREADSIFT_TARGET=worker" "smoke";
    };
    "smoke:container" = {
      after = [
        "ci:install"
        "container:build"
      ];
      exec = playwright "THREADSIFT_TARGET=container" "smoke";
    };
    "live:worker" = {
      after = [ "web:build" ];
      exec = playwright "THREADSIFT_TARGET=worker" "live";
    };
    "live:container" = {
      after = [
        "ci:install"
        "live:image"
      ];
      exec = playwright "THREADSIFT_LIVE=1 THREADSIFT_TARGET=container" "live";
    };
    "x-api:probe" = {
      after = [ "ci:install" ];
      wantedBy = [ ];
      showOutput = true;
      exec = "node tools/x-api-probe.ts";
    };
  };
}
