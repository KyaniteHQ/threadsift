import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { nodeReaches } from "../shared/called-source.ts";
import { claimOf, claimsReached, emptyOf, passesWithout } from "../shared/test-claims.ts";
import type { Claim, Known } from "../shared/test-claims.ts";
import {
  ancestorsOf,
  calledName,
  constantOf,
  functionAround,
  initOf,
  isFunction,
  isWithin,
  methodOf,
  nameOf,
  namedBy,
  propertyOf,
  readsOf,
  receiverOf,
  resolved,
  statementOf,
  unwrapped,
  variableOf,
} from "../shared/test-syntax.ts";

type Node = ESTree.Node;

const FAILS = new Set(["throws", "rejects"]);

const THROWS = new Set(["toThrow", "toThrowError"]);

const EXACT = new Set(["toBe", "toEqual", "toStrictEqual"]);

const STATUS = /status|\bcode\b/iu;

const STATUS_READ = /\.status\b|\.ok\b(?!\()/u;

const ONE_STATUS = /^\/\^?(?:\\b)?[1-5]\d\d(?!\d)/u;

const REMOVAL = /\bdelete\(|["'`]DELETE["'`]/u;

const SKIPS = new Set(["skip", "skipIf", "runIf", "todo", "fixme"]);

const TESTS = /^(?:it|test|describe|suite|t|context|ctx|task)$/u;

const LEAST_STATUS = 100;

const MOST_SUCCESS = 300;

const TWO_STATUSES = /\b[1-5]\d\d\b[\s\S]*\b[1-5]\d\d\b/u;

const REFUSES = /\bfail\(|\bthrow\b/u;

const MOST_STATUS = 599;

const HAS_ONE = new Set(["includes", "has"]);

const IN_PAGE = new Set(["evaluate", "evaluateAll", "$eval", "$$eval"]);

const NOT_COUNTED =
  /\bMath\.|\.now\(|\bcpuUsage\b|\b(?:evaluate|evaluateAll|boundingBox|getBoundingClientRect)\(|status/iu;

const NOT_COUNTED_NAME = /(?:^(?:width|height|top|left|right|bottom)|Ms|At|until|due|status)$/iu;

function isInPage(context: Context, node: Node): boolean {
  return ancestorsOf(node).some((each) => {
    if (IN_PAGE.has(methodOf(each) ?? "")) return true;

    const name = isFunction(each) ? namedBy(each) : null;

    return (
      name !== null &&
      readsOf(context, name).some(({ parent }) => IN_PAGE.has(methodOf(parent) ?? ""))
    );
  });
}

function isStatusNumber(context: Context, node: Node | null | undefined): boolean {
  const value = node === null || node === undefined ? undefined : constantOf(context, node);

  return typeof value === "number" && value >= LEAST_STATUS && value <= MOST_STATUS;
}

function isStatus(context: Context, node: Node): boolean {
  const { sourceCode } = context;
  const bare = unwrapped(node);
  const origin = resolved(context, node);
  const isNamed = [bare, origin].some((each) =>
    STATUS.test((each.type === "CallExpression" ? calledName(each) : nameOf(each)) ?? ""),
  );

  if (!isNamed) {
    return (
      sourceCode.getText(origin).startsWith("String(") && STATUS.test(sourceCode.getText(origin))
    );
  }

  const [root = ""] = /^\w+/u.exec(sourceCode.getText(origin)) ?? [];
  const answer = context.sourceCode.getScope(node).set.get(root)?.defs[0]?.node;

  return answer === undefined || !REMOVAL.test(sourceCode.getText(answer));
}

function isStatusTest(context: Context, node: Node, operator: RegExp): boolean {
  if (node.type !== "BinaryExpression" || !operator.test(node.operator)) return false;

  return isStatusNumber(context, node.right) && isStatus(context, node.left);
}

function listsStatuses(context: Context, node: Node): boolean {
  const list = resolved(context, node);
  const elements =
    list.type === "NewExpression" ? resolved(context, list.arguments[0] ?? list) : list;

  return (
    elements.type === "ArrayExpression" &&
    elements.elements.length > 1 &&
    elements.elements.every((each) => isStatusNumber(context, each))
  );
}

function acceptsSeveral(context: Context, node: Node): boolean {
  if (node.type === "LogicalExpression") {
    const operator = node.operator === "||" ? /^={2,3}$/u : /^!={1,2}$/u;

    return (
      node.operator !== "??" &&
      isStatusTest(context, node.left, operator) &&
      isStatusTest(context, node.right, operator)
    );
  }

  if (node.type === "BinaryExpression") {
    const limit = constantOf(context, node.right);

    return (
      /^[<>]=?$/u.test(node.operator) &&
      typeof limit === "number" &&
      limit > MOST_SUCCESS &&
      limit <= MOST_STATUS &&
      isStatus(context, node.left)
    );
  }

  if (node.type !== "CallExpression" || !HAS_ONE.has(methodOf(node) ?? "")) return false;

  const receiver = receiverOf(node);
  const [asked] = node.arguments;

  return (
    receiver !== null &&
    asked !== undefined &&
    listsStatuses(context, receiver) &&
    isStatus(context, asked)
  );
}

function claimsSeveral(context: Context, { matcher, negated, subject, expected }: Claim): boolean {
  if (negated || expected === undefined) return false;

  if (matcher === "toContain") {
    return listsStatuses(context, subject) && isStatus(context, expected);
  }

  if (matcher === "toSatisfy") {
    return (
      isStatus(context, subject) &&
      TWO_STATUSES.test(context.sourceCode.getText(resolved(context, expected)))
    );
  }

  if (matcher === "toBeGreaterThanOrEqual" || matcher === "toBeGreaterThan") {
    return isStatusNumber(context, expected) && isStatus(context, subject);
  }

  return (
    matcher === "toMatch" &&
    isStatus(context, subject) &&
    expected.type === "Literal" &&
    "regex" in expected &&
    (!ONE_STATUS.test(expected.raw ?? "") || expected.raw?.includes("|") === true)
  );
}

function isAsserted(node: Node): boolean {
  return ancestorsOf(node).some((each) => {
    if (each.type !== "CallExpression") return false;

    const receiver = receiverOf(each);

    return receiver?.type === "Identifier"
      ? receiver.name === "assert"
      : calledName(each) === "assert" || calledName(each) === "expect";
  });
}

const DECIDES = new Set([
  "BinaryExpression",
  "UnaryExpression",
  "LogicalExpression",
  "ConditionalExpression",
  "IfStatement",
  "SwitchStatement",
  "ReturnStatement",
  "Property",
]);

function decides(read: Node): boolean {
  const statement = statementOf(read);

  return (
    isAsserted(read) ||
    ancestorsOf(read).some((each) => isWithin(each, statement) && DECIDES.has(each.type))
  );
}

function checksStatus(context: Context, identifier: Node): boolean {
  const { parent } = identifier;

  if (parent?.type === "MemberExpression" && parent.object === identifier) {
    return ["status", "ok"].includes(nameOf(parent) ?? "") && decides(parent);
  }

  if (parent?.type !== "CallExpression" || parent.callee === identifier) return false;

  return (
    nodeReaches(context, parent, STATUS_READ) ||
    (parent.parent.type === "MemberExpression" && nameOf(parent.parent) === "toBeOK")
  );
}

function readsStatus(context: Context, answer: Node): boolean {
  return (variableOf(context, answer)?.references ?? []).some(({ identifier }) =>
    checksStatus(context, identifier),
  );
}

interface Limit {
  readonly node: Node;
  readonly subject: Node;
  readonly bound: Node;
  readonly isOpen: boolean;
}

interface Limits {
  readonly most: ReadonlyArray<Limit>;
  readonly least: ReadonlyArray<Limit>;
}

const NONE: Limits = { most: [], least: [] };

function limitsIn(node: Node): Limits {
  if (node.type === "LogicalExpression" && node.operator === "&&") {
    const left = limitsIn(node.left);
    const right = limitsIn(node.right);

    return { most: [...left.most, ...right.most], least: [...left.least, ...right.least] };
  }

  if (node.type !== "BinaryExpression" || !/^[<>]=?$/u.test(node.operator)) return NONE;

  const isOpen = node.operator.length === 1;
  const [small, large] = node.operator.startsWith("<")
    ? [node.left, node.right]
    : [node.right, node.left];

  return {
    most: [{ node, subject: small, bound: large, isOpen }],
    least: [{ node, subject: large, bound: small, isOpen }],
  };
}

function limitsOf({ node, matcher, negated, subject, expected }: Claim): Limits {
  const isTrue = matcher === "toBe" && expected?.type === "Literal" && expected.value === true;

  if ((matcher === "toBeTruthy" || isTrue) && !negated) return limitsIn(subject);

  const side = /^toBe(?<side>Less|Greater)Than(?<closed>OrEqual)?$/u.exec(matcher)?.groups;

  if (side === undefined || expected === undefined) return NONE;

  const isClosed = side["closed"] !== undefined;
  const limit = { node, subject, bound: expected, isOpen: negated ? isClosed : !isClosed };

  return (side["side"] === "Less") === negated
    ? { most: [], least: [limit] }
    : { most: [limit], least: [] };
}

function acceptsZero(context: Context, { bound, isOpen }: Limit): boolean {
  const limit = constantOf(context, bound);

  return typeof limit === "number" && Number.isInteger(limit) && limit > (isOpen ? 1 : 0);
}

function excludesZero(context: Context, { bound, isOpen }: Limit): boolean {
  const limit = constantOf(context, bound);

  return typeof limit !== "number" || (isOpen ? limit >= 0 : limit > 0);
}

function isCount(context: Context, subject: Node): boolean {
  const bare = unwrapped(subject);
  const origin = resolved(context, subject);

  if (origin.type === "BinaryExpression" || origin.type === "Literal") return false;

  const declared = variableOf(context, bare)?.defs[0];

  if (declared?.type === "Parameter" || declared?.parent?.parent?.type === "ForOfStatement") {
    return false;
  }

  return (
    !NOT_COUNTED_NAME.test(nameOf(bare) ?? "") &&
    !NOT_COUNTED.test(context.sourceCode.getText(origin))
  );
}

function isShownBy(context: Context, claim: Claim, subject: Node): boolean {
  const { sourceCode } = context;
  const wanted = [sourceCode.getText(subject), sourceCode.getText(resolved(context, subject))];
  const claimed = sourceCode.getText(claim.subject);
  const isSame = wanted.includes(claimed);

  if (EXACT.has(claim.matcher) && !claim.negated && isSame && claim.expected !== undefined) {
    return subject.type === "Identifier" || constantOf(context, claim.expected) !== 0;
  }

  if (
    limitsOf(claim).least.some(
      (least) => wanted.includes(sourceCode.getText(least.subject)) && excludesZero(context, least),
    )
  ) {
    return true;
  }

  if (isSame) return claim.matcher === "toBeTruthy" && !claim.negated;

  const isEmpty = claim.expected !== undefined && emptyOf(claim.expected) !== null;

  const isWhole = wanted.some((text) => {
    const whole = text.replace(/\.(?:length|size)$/u, "");

    return (
      whole !== text &&
      (claimed === whole || claimed.startsWith(`${whole}.`) || whole.startsWith(`${claimed}.`))
    );
  });

  return isWhole && !claim.negated && !isEmpty && claim.matcher !== "toBeDefined";
}

function answerOf(node: ESTree.CallExpression): Node | null {
  if (methodOf(node) === "json" && node.arguments.length === 0) {
    const receiver = receiverOf(node);

    return receiver === null ? null : unwrapped(receiver);
  }

  const [text] = node.arguments;
  const receiver = receiverOf(node);

  return methodOf(node) === "parse" &&
    receiver?.type === "Identifier" &&
    receiver.name === "JSON" &&
    text?.type === "MemberExpression" &&
    nameOf(text) === "body"
    ? text.object
    : null;
}

function isAnswer(context: Context, node: Node): boolean {
  if (node.type === "CallExpression") {
    return /^(?:get|post|put|patch|delete|fetch|request|send)$/u.test(calledName(node) ?? "");
  }

  const init = initOf(context, node);

  return init !== null && isAnswer(context, unwrapped(init));
}

function acceptsAnyError(context: Context, expected: Node | undefined): boolean {
  if (expected === undefined) return true;

  const wanted = resolved(context, expected);

  return nameOf(wanted) === "Error" || (wanted.type === "Literal" && wanted.value === "");
}

function swallowedIn(context: Context, node: ESTree.CallExpression): Known | null {
  const name = methodOf(node);
  const caught = name === "then" ? node.arguments[1] : node.arguments[0];

  if ((name !== "catch" && name !== "then") || caught?.type !== "ArrowFunctionExpression") {
    return null;
  }

  const { body, params } = caught;

  return params.length === 0 && body.type === "Literal"
    ? { value: constantOf(context, body) }
    : null;
}

function isAnyRejection(context: Context, { node, subject, expected }: Claim): boolean {
  const around = functionAround(node);

  return (
    nameOf(unwrapped(subject)) === "status" &&
    expected?.type === "Literal" &&
    expected.value === "rejected" &&
    around !== null &&
    !/\breason\b/u.test(context.sourceCode.getText(around))
  );
}

function marksOnly(context: Context, { body }: ESTree.CatchClause): boolean {
  const [step, second] = body.body;

  if (second !== undefined || step?.type !== "ExpressionStatement") return false;

  const { expression } = step;

  return (
    expression.type === "AssignmentExpression" &&
    expression.right.type === "Literal" &&
    typeof expression.right.value === "boolean" &&
    readsOf(context, expression.left).some((read) => claimsReached(context, read).length > 0)
  );
}

function isText(context: Context, node: Node | undefined): boolean {
  if (node === undefined) return false;

  const value = resolved(context, node);

  return (
    value.type === "TemplateLiteral" ||
    (value.type === "Literal" && typeof value.value === "string")
  );
}

function missingIn(test: Node): Node | null {
  if (test.type === "UnaryExpression") return test.operator === "!" ? test.argument : null;

  if (test.type === "LogicalExpression") return missingIn(test.left) ?? missingIn(test.right);

  if (test.type !== "BinaryExpression" || !/^={2,3}$/u.test(test.operator)) return null;

  const { left, right } = test;
  const isNothing =
    nameOf(right) === "undefined" ||
    (right.type === "Literal" && (right.value === null || right.value === 0));

  return isNothing && left.type !== "PrivateIdentifier" ? left : null;
}

function presentIn(test: Node): Node | null {
  if (test.type !== "BinaryExpression") return test.type === "Identifier" ? test : null;

  const { left, operator, right } = test;
  const isNothing =
    nameOf(right) === "undefined" || (right.type === "Literal" && right.value === null);

  return isNothing && /^!={1,2}$/u.test(operator) ? left : null;
}

function isRead(context: Context, node: Node): boolean {
  const bare = unwrapped(node);
  const root = /^\w+/u.exec(context.sourceCode.getText(bare))?.[0];

  if (root === undefined) return false;

  if (bare.type === "CallExpression") return bare !== node;

  const definition = [...ancestorsOf(node), node]
    .map((each) => context.sourceCode.getScope(each).set.get(root)?.defs[0])
    .find((each) => each !== undefined);

  return (
    definition?.node.type === "VariableDeclarator" &&
    definition.node.init !== null &&
    /\(/u.test(context.sourceCode.getText(definition.node.init))
  );
}

function leavesEmpty(node: Node): boolean | null {
  const step = node.type === "BlockStatement" && node.body.length === 1 ? node.body[0] : node;

  if (step?.type !== "ReturnStatement") return null;

  return step.argument === null || emptyOf(step.argument) !== null;
}

export const testProofRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a test that can pass without proving anything: an unnamed error, a skip, one of several statuses, only an upper limit, a missing value that counts as an empty one, and an answer whose status nobody reads.",
    },
    messages: {
      anyError:
        "Any error passes this, also a mistyped name or statement. Pass a second argument that names the expected error, such as a RegExp for its message.",
      skipped:
        "A skipped test proves nothing and looks green. Fail when a need of the test is missing, or delete the test.",
      eitherStatus:
        "This accepts several different answers, so it cannot show which one the code gives. Assert the one status that this case expects.",
      onlyAtMost:
        "Zero passes this limit too, also when the thing never ran. Assert the exact count, or the least count as well.",
      absent:
        "This check also passes when the thing it is about does not exist. Fail when the value is missing: assert it first, throw, or compare without a fallback.",
      unreadStatus:
        "This reads the body of an answer without its status, so a refusal can pass for the expected answer. Assert the status first.",
    },
  },
  createOnce(context) {
    const claims: Array<Claim> = [];

    function checkLimits(claim: Claim): void {
      const around = functionAround(claim.node);
      const { least, most } = limitsOf(claim);
      const { sourceCode } = context;

      for (const limit of most) {
        const { node, subject } = limit;

        if (!acceptsZero(context, limit) || !isCount(context, subject)) continue;

        const text = sourceCode.getText(subject);

        const hasLeast =
          least.some(
            (each) => sourceCode.getText(each.subject) === text && excludesZero(context, each),
          ) ||
          claims.some(
            (each) =>
              each !== claim &&
              (around === null || isWithin(each.node, around)) &&
              isShownBy(context, each, subject),
          );

        if (!hasLeast) context.report({ node, messageId: "onlyAtMost" });
      }
    }

    function checkSeveral(node: Node): void {
      if (!acceptsSeveral(context, node)) return;

      const { parent } = node;

      const isRefused =
        parent?.type === "IfStatement" &&
        parent.test === node &&
        REFUSES.test(context.sourceCode.getText(parent.consequent));

      const isDecided =
        node.type === "LogicalExpression" && node.operator === "&&"
          ? isRefused
          : claimsReached(context, node).length > 0;

      if (isDecided) {
        context.report({ node, messageId: "eitherStatus" });
      }
    }

    const guards: Array<ESTree.IfStatement> = [];

    function checkGuard({ alternate, consequent, test }: ESTree.IfStatement): void {
      const missing = missingIn(test);

      if (missing !== null && leavesEmpty(consequent) === true) {
        if (isInPage(context, test)) {
          context.report({ node: consequent, messageId: "absent" });

          return;
        }

        const around = functionAround(test);
        const isSilent = context.sourceCode.getText(consequent).includes("return;");

        const skips = claims.some(
          ({ node }) => node.range[0] > consequent.range[1] && functionAround(node) === around,
        );

        if (isSilent && skips && isRead(context, missing)) {
          context.report({ node: consequent, messageId: "absent" });
        }
      }

      const present = alternate === null ? presentIn(test) : null;

      if (
        present !== null &&
        isRead(context, present) &&
        claims.some(({ node }) => isWithin(node, consequent))
      ) {
        context.report({ node: test, messageId: "absent" });
      }
    }

    function checkFallback(node: ESTree.LogicalExpression): void {
      const held = emptyOf(node.right);

      if (held === null || node.operator === "&&") return;

      const { parent } = node;

      const isReturned =
        parent.type === "ReturnStatement" ||
        (parent.type === "ArrowFunctionExpression" && parent.body === node);

      const isOptional = node.left.type === "ChainExpression" && held.value !== null;

      if (
        (isOptional && (isReturned || isInPage(context, node))) ||
        passesWithout(context, node, node.left, held)
      ) {
        context.report({ node, messageId: "absent" });
      }
    }

    return {
      before() {
        claims.length = 0;
        guards.length = 0;
      },
      "Program:exit"() {
        for (const claim of claims) checkLimits(claim);

        for (const guard of guards) checkGuard(guard);
      },
      IfStatement(node) {
        guards.push(node);
      },
      ConditionalExpression(node) {
        const missing = missingIn(node.test);

        if (missing !== null && emptyOf(node.consequent) !== null && isInPage(context, node)) {
          context.report({ node: node.consequent, messageId: "absent" });
        }
      },
      MemberExpression(node) {
        const isCalled = node.parent.type === "CallExpression" && node.parent.callee === node;

        if (
          !isCalled &&
          SKIPS.has(nameOf(node) ?? "") &&
          node.object.type === "Identifier" &&
          TESTS.test(node.object.name) &&
          node.parent.type !== "MemberExpression"
        ) {
          context.report({ node, messageId: "skipped" });
        }
      },
      CallExpression(node) {
        const name = methodOf(node);
        const receiver = receiverOf(node);

        if (
          TESTS.test(calledName(node) ?? "") &&
          node.arguments.some((each) => propertyOf(each, "skip") !== null)
        ) {
          context.report({ node, messageId: "skipped" });
        }

        checkSeveral(node);

        const claim = claimOf(node);

        if (claim !== null) {
          claims.push(claim);

          if (claimsSeveral(context, claim)) {
            context.report({ node, messageId: "eitherStatus" });
          }
        }

        if (claim !== null && isAnyRejection(context, claim)) {
          context.report({ node, messageId: "anyError" });
        }

        if (name === null || receiver === null) return;

        const [, expected] = node.arguments;

        if (
          FAILS.has(name) &&
          receiver.type === "Identifier" &&
          receiver.name === "assert" &&
          (acceptsAnyError(context, expected) || isText(context, expected))
        ) {
          context.report({ node, messageId: "anyError" });
        }

        const swallowed = swallowedIn(context, node);

        if (swallowed !== null && passesWithout(context, node, node, swallowed)) {
          context.report({ node, messageId: "anyError" });
        }

        if (
          name === "toBeInstanceOf" &&
          claim?.negated === false &&
          /\brejects\b/u.test(context.sourceCode.getText(receiver)) &&
          acceptsAnyError(context, claim.expected)
        ) {
          context.report({ node, messageId: "anyError" });
        }

        if (
          THROWS.has(name) &&
          claim?.negated === false &&
          acceptsAnyError(context, claim.expected)
        ) {
          context.report({ node, messageId: "anyError" });
        }

        if (SKIPS.has(name) && receiver.type === "Identifier" && TESTS.test(receiver.name)) {
          context.report({ node, messageId: "skipped" });
        }

        const answer = answerOf(node);

        if (answer === null || !isAnswer(context, answer)) return;

        if (answer.type === "CallExpression" || !readsStatus(context, answer)) {
          context.report({ node, messageId: "unreadStatus" });
        }
      },
      CatchClause(node) {
        if (node.param === null && marksOnly(context, node)) {
          context.report({ node, messageId: "anyError" });
        }
      },
      BinaryExpression: checkSeveral,
      LogicalExpression(node) {
        checkSeveral(node);
        checkFallback(node);
      },
      ChainExpression(node) {
        if (passesWithout(context, node, node, { value: undefined })) {
          context.report({ node, messageId: "absent" });
        }
      },
    };
  },
});
