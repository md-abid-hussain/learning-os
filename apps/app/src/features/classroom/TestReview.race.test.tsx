// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ useTest: vi.fn(() => ({ status: "loading" })), status: "loading" as "loading" | "ready" }));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ status: h.status, user: h.status === "ready" ? { uid: "u1" } : null }) }));
vi.mock("./exam/useTest", () => ({ useTest: h.useTest }));
vi.mock("./lib/classes", () => ({ usePerson: () => ({ db: null, person: { uid: "", isAnonymous: true } }) }));
vi.mock("./lib/groups", () => ({ listSubmissions: vi.fn(), listMembers: vi.fn(), memberLabel: () => "", confirmMark: vi.fn() }));

import { Component } from "./TestReview";

const open = () =>
  render(
    <MemoryRouter initialEntries={["/classroom/tests/t1/review?c=c1"]}>
      <Routes>
        <Route path="/classroom/tests/:testId/review" element={<Component />} />
      </Routes>
    </MemoryRouter>,
  );

describe("Marks to confirm after a reload", () => {
  it("does not look the test up as a learner-less page while the person is not known", () => {
    h.status = "loading";
    h.useTest.mockClear();
    open();
    expect(h.useTest).toHaveBeenCalledWith("c1", "t1", "", false);
  });
  it("looks it up once the person is known", () => {
    h.status = "ready";
    h.useTest.mockClear();
    open();
    expect(h.useTest).toHaveBeenCalledWith("c1", "t1", "u1", true);
  });
});
