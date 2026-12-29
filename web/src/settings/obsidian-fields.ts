import { VAULT_FOLDER_MAX, VAULT_NAME_MAX } from "../../../src/core/contract/vault-contract.ts";

const FIELD = {
  type: "text",
  autoComplete: "off",
  required: true,
  maxLength: VAULT_NAME_MAX,
} as const;

export const REPOSITORY = { ...FIELD, name: "repository" };

export const BRANCH = { ...FIELD, name: "branch" };

export const FOLDER = { ...FIELD, name: "folder", maxLength: VAULT_FOLDER_MAX };
