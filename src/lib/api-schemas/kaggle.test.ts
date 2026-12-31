import { describe, expect, it } from "vitest";

import {
  KAGGLE_JOB_STATUSES,
  KaggleCancelRequest,
  KaggleCredential,
  KaggleJob,
  KaggleJobStatus,
  KaggleNotebookRef,
  KaggleRunSpec,
  KaggleVersionLabel,
} from "./kaggle";

const runSpec = {
  notebookRef: "owner/my-notebook",
  title: "A reasonable title",
  code: "print('hi')",
  language: "python",
  kernelType: "script",
  accelerator: "gpu",
  internet: false,
  sessionTimeoutSeconds: 600,
  datasetSources: [],
} as const;

const job = {
  jobId: "1234567",
  username: "someone",
  notebookRef: "owner/slug",
  notebookUrl: "https://www.kaggle.com/code/owner/slug",
  title: "Run",
  versionLabel: "v1",
  versionNumber: 1,
  status: "running",
  failureMessage: null,
  submittedAt: 1,
  completedAt: null,
  sessionId: null,
} as const;

const jobTarget = {
  credential: { key: "12345678" },
  notebookRef: "owner/slug",
  versionLabel: "v1",
} as const;

describe("KaggleJobStatus", () => {
  it("accepts every flattened Kaggle status and rejects anything else", () => {
    for (const status of KAGGLE_JOB_STATUSES) {
      expect(KaggleJobStatus.safeParse(status).success).toBe(true);
    }
    expect(KaggleJobStatus.safeParse("done").success).toBe(false);
  });
});

describe("KaggleCredential", () => {
  it("accepts a bare KGAT key with no username", () => {
    expect(KaggleCredential.safeParse({ key: "12345678" }).success).toBe(true);
  });

  it("accepts kaggle.json username shapes and rejects the rest", () => {
    expect(KaggleCredential.safeParse({ username: "a.b-c_d", key: "12345678" }).success).toBe(true);
    expect(KaggleCredential.safeParse({ username: "has space", key: "12345678" }).success).toBe(false);
    expect(KaggleCredential.safeParse({ username: "", key: "12345678" }).success).toBe(false);
  });

  it("bounds the key at 8..512 characters", () => {
    expect(KaggleCredential.safeParse({ key: "short" }).success).toBe(false);
    expect(KaggleCredential.safeParse({ key: "k".repeat(512) }).success).toBe(true);
    expect(KaggleCredential.safeParse({ key: "k".repeat(513) }).success).toBe(false);
  });
});

describe("KaggleNotebookRef", () => {
  it("requires exactly owner/slug", () => {
    expect(KaggleNotebookRef.safeParse("owner/slug").success).toBe(true);
    expect(KaggleNotebookRef.safeParse("noslash").success).toBe(false);
    expect(KaggleNotebookRef.safeParse("a/b/c").success).toBe(false);
    expect(KaggleNotebookRef.safeParse("/slug").success).toBe(false);
    expect(KaggleNotebookRef.safeParse("owner/").success).toBe(false);
  });

  it("bounds each part at 60 characters", () => {
    expect(KaggleNotebookRef.safeParse(`${"o".repeat(60)}/slug`).success).toBe(true);
    expect(KaggleNotebookRef.safeParse(`${"o".repeat(61)}/slug`).success).toBe(false);
    expect(KaggleNotebookRef.safeParse(`owner/${"s".repeat(60)}`).success).toBe(true);
    expect(KaggleNotebookRef.safeParse(`owner/${"s".repeat(61)}`).success).toBe(false);
  });
});

describe("KaggleVersionLabel", () => {
  it("requires a v<N> label with a non-zero first digit", () => {
    expect(KaggleVersionLabel.safeParse("v3").success).toBe(true);
    expect(KaggleVersionLabel.safeParse("v1234567").success).toBe(true);
    expect(KaggleVersionLabel.safeParse("v12345678").success).toBe(false);
    expect(KaggleVersionLabel.safeParse("3").success).toBe(false);
    expect(KaggleVersionLabel.safeParse("v0").success).toBe(false);
    expect(KaggleVersionLabel.safeParse("V3").success).toBe(false);
  });
});

describe("KaggleRunSpec", () => {
  it("accepts a valid run spec unchanged", () => {
    expect(KaggleRunSpec.parse(runSpec)).toEqual(runSpec);
  });

  it("bounds the session timeout at 60..32400 seconds", () => {
    expect(KaggleRunSpec.safeParse({ ...runSpec, sessionTimeoutSeconds: 59 }).success).toBe(false);
    expect(KaggleRunSpec.safeParse({ ...runSpec, sessionTimeoutSeconds: 60 }).success).toBe(true);
    expect(KaggleRunSpec.safeParse({ ...runSpec, sessionTimeoutSeconds: 32_400 }).success).toBe(true);
    expect(KaggleRunSpec.safeParse({ ...runSpec, sessionTimeoutSeconds: 32_401 }).success).toBe(false);
  });

  it("rejects empty code, short titles, unknown enums and too many datasets", () => {
    expect(KaggleRunSpec.safeParse({ ...runSpec, code: "" }).success).toBe(false);
    expect(KaggleRunSpec.safeParse({ ...runSpec, title: "tiny" }).success).toBe(false);
    expect(KaggleRunSpec.safeParse({ ...runSpec, language: "go" }).success).toBe(false);
    expect(KaggleRunSpec.safeParse({ ...runSpec, accelerator: "gpu-x" }).success).toBe(false);
    expect(KaggleRunSpec.safeParse({ ...runSpec, internet: "yes" }).success).toBe(false);
    const datasets = Array.from({ length: 11 }, () => "owner/dataset");
    expect(KaggleRunSpec.safeParse({ ...runSpec, datasetSources: datasets }).success).toBe(false);
  });
});

describe("KaggleJob", () => {
  it("accepts a valid job record", () => {
    expect(KaggleJob.parse(job)).toEqual(job);
  });

  it("rejects unknown statuses and mistyped nullable fields", () => {
    expect(KaggleJob.safeParse({ ...job, status: "done" }).success).toBe(false);
    expect(KaggleJob.safeParse({ ...job, completedAt: "now" }).success).toBe(false);
    expect(KaggleJob.safeParse({ ...job, failureMessage: 42 }).success).toBe(false);
  });
});

describe("KaggleCancelRequest", () => {
  it("requires a session id or an explicit null (unknown session)", () => {
    expect(KaggleCancelRequest.safeParse({ ...jobTarget, sessionId: null }).success).toBe(true);
    expect(KaggleCancelRequest.safeParse({ ...jobTarget, sessionId: 1 }).success).toBe(true);
    expect(KaggleCancelRequest.safeParse({ ...jobTarget, sessionId: 0 }).success).toBe(false);
    expect(KaggleCancelRequest.safeParse({ ...jobTarget, sessionId: 2_000_000_001 }).success).toBe(false);
    expect(KaggleCancelRequest.safeParse(jobTarget).success).toBe(false);
  });
});
