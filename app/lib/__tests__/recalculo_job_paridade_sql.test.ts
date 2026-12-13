import { describe, it, expect } from "vitest";
import { RECALCULO_JOB_STATUS } from "@/lib/ficha/recalculo_job";
import { literaisDaRestricao } from "./base_sql";

describe("recalculo_job.status TypeScript × banco", () => {
  it("RECALCULO_JOB_STATUS = CHECK recalculo_job_status_check", () => {
    expect([...RECALCULO_JOB_STATUS].sort()).toEqual(literaisDaRestricao("recalculo_job_status_check").sort());
  });
});
