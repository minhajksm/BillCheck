import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Stack } from "expo-router";
import {
  act,
  fireEvent,
  renderRouter,
  screen,
  waitFor,
} from "expo-router/testing-library";

import CoversScreen from "@/app/members/[memberId]/covers";
import NewCoverScreen from "@/app/members/[memberId]/covers/new";
import PlanScreen from "@/app/members/[memberId]/plan";
import SchemesHubScreen from "@/app/members/[memberId]/schemes";
import MemberScreen from "@/app/members/[memberId]";
import { AuthProvider, useAuth } from "@/auth/auth-context";
import { ToastProvider } from "@/components/toast";
import { stepName, stepText } from "@/data/stack-copy";
import type { PlanStep } from "@/data/stack-api";
import i18n from "@/i18n";
import en from "@/i18n/locales/en.json";
import { installFakeApi } from "@/test-utils/fake-api";
import { resetTokenStore } from "@/test-utils/memory-token-store";

jest.mock("@/auth/token-store", () =>
  jest.requireActual("@/test-utils/memory-token-store"),
);
jest.mock("@expo/vector-icons/Feather", () => () => null);

function TestLayout() {
  return (
    <AuthProvider>
      <ToastProvider>
        <Navigator />
      </ToastProvider>
    </AuthProvider>
  );
}

function Navigator() {
  const { state } = useAuth();
  return state.status === "loading" ? null : (
    <Stack screenOptions={{ headerShown: false }} />
  );
}

const routes = {
  _layout: TestLayout,
  "members/[memberId]": MemberScreen,
  "members/[memberId]/covers": CoversScreen,
  "members/[memberId]/covers/new": NewCoverScreen,
  "members/[memberId]/plan": PlanScreen,
  "members/[memberId]/schemes": SchemesHubScreen,
};

let server: ReturnType<typeof installFakeApi>;

beforeEach(async () => {
  await i18n.changeLanguage("en");
  server = installFakeApi();
  server.users.set("+919876543210", {
    id: "u1",
    phone: "+919876543210",
    name: "Rohan Sharma",
  });
  server.sessions.set("saved-token", "+919876543210");
  resetTokenStore("saved-token");
});

const memberId = () => server.members[0].id;

describe("the way in", () => {
  it("is not offered while the API has the helper off", async () => {
    renderRouter(routes, { initialUrl: `/members/${memberId()}` });
    await screen.findByText(server.members[0].name);
    await waitFor(() => expect(server.calls).toContain("GET /health"));
    expect(screen.queryByText("Find Papa's schemes")).toBeNull();
  });

  it("is offered once it is on, and opens the schemes", async () => {
    server.stackOptimizer = true;
    const router = renderRouter(routes, {
      initialUrl: `/members/${memberId()}`,
    });
    fireEvent.press(await screen.findByText("Find Papa's schemes"));
    await waitFor(() =>
      expect(router.getPathname()).toBe(`/members/${memberId()}/schemes`),
    );
  });
});

describe("covers", () => {
  it("adds one with the terms that matter, and lists it", async () => {
    renderRouter(routes, { initialUrl: `/members/${memberId()}/covers` });
    expect(await screen.findByText("No covers added yet.")).toBeTruthy();

    fireEvent.press(screen.getByText("Add a cover"));
    fireEvent.press(await screen.findByText("Group or employer policy"));
    fireEvent.press(screen.getByText("Yes"));
    fireEvent.changeText(screen.getByLabelText("Co-pay in percent"), "10");
    await act(async () => fireEvent.press(screen.getByText("Add cover")));

    expect(server.covers).toHaveLength(1);
    expect(server.covers[0]).toMatchObject({
      kind: "group_policy",
      room_rent_capped: true,
      copay_percent: 10,
      deductible: null,
    });
    expect(
      await screen.findByText("Room rent is capped · 10% co-pay"),
    ).toBeTruthy();
  });

  it("refuses a co-pay over 100 before sending it", async () => {
    renderRouter(routes, { initialUrl: `/members/${memberId()}/covers/new` });
    fireEvent.press(await screen.findByText("Personal health policy"));
    fireEvent.changeText(screen.getByLabelText("Co-pay in percent"), "150");
    await act(async () => fireEvent.press(screen.getByText("Add cover")));

    expect(
      await screen.findByText("Enter a number from 0 to 100."),
    ).toBeTruthy();
    expect(server.covers).toHaveLength(0);
  });

  it("removes one", async () => {
    server.covers = [
      {
        id: "c-1",
        kind: "pmjay_70plus",
        provider: null,
        room_rent_capped: null,
        deductible: null,
        copay_percent: null,
      },
    ];
    renderRouter(routes, { initialUrl: `/members/${memberId()}/covers` });
    const remove = await screen.findByText("Remove");
    await act(async () => fireEvent.press(remove));
    expect(await screen.findByText("No covers added yet.")).toBeTruthy();
  });
});

describe("the plan", () => {
  it("asks the room question first and sends what was answered", async () => {
    renderRouter(routes, { initialUrl: `/members/${memberId()}/plan` });
    expect(await screen.findByText("One answer needed")).toBeTruthy();
    expect(server.lastPlanRequest).toMatchObject({
      admission_type: "planned",
      wants_private_room: null,
      state: "MH",
    });

    fireEvent.press(screen.getAllByText("No")[0]);
    expect(
      await screen.findByText("The scheme package is usually the one to use"),
    ).toBeTruthy();
    expect(server.lastPlanRequest).toMatchObject({ wants_private_room: false });
  });

  it("groups rules nobody has checked into one notice of questions for the desk, never statements", async () => {
    renderRouter(routes, { initialUrl: `/members/${memberId()}/plan` });
    fireEvent.press((await screen.findAllByText("No"))[0]);

    expect(
      await screen.findByText("Ask the hospital's Arogyamitra desk"),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "• Whether the 70+ card can be used for this admission",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "• Whether this hospital and speciality are listed for the scheme",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(en.stack.steps.use_70plus_card)).toBeNull();
    // Said once for all of them, not once per line.
    expect(
      screen.getAllByText("Not checked against an official source yet."),
    ).toHaveLength(1);
    expect(screen.getAllByText(/Where to check/)).toHaveLength(1);
  });

  it("states a rule that has been checked, with the date", async () => {
    server.rulesVerified = true;
    renderRouter(routes, { initialUrl: `/members/${memberId()}/plan` });
    fireEvent.press((await screen.findAllByText("No"))[0]);

    expect(
      await screen.findByText(en.stack.steps.use_70plus_card),
    ).toBeTruthy();
    expect(screen.getAllByText(/Checked on/).length).toBeGreaterThan(0);
  });

  it("shows a deductible in rupees with Indian grouping", async () => {
    server.rulesVerified = true;
    renderRouter(routes, { initialUrl: `/members/${memberId()}/plan` });
    fireEvent.press((await screen.findAllByText("Yes"))[0]);

    expect(
      await screen.findByText(
        "The super top-up starts to pay after ₹5,00,000 of admissible hospital costs in the year.",
      ),
    ).toBeTruthy();
  });

  it("in an emergency, does not ask about rooms", async () => {
    renderRouter(routes, { initialUrl: `/members/${memberId()}/plan` });
    fireEvent.press(await screen.findByText("Emergency"));
    expect(await screen.findByText("Emergency: treatment first")).toBeTruthy();
    expect(screen.queryByText("Do you want a private room?")).toBeNull();
  });

  it("asks for the date of birth when the plan needs it", async () => {
    server.failPlan = "member_age_needed";
    renderRouter(routes, { initialUrl: `/members/${memberId()}/plan` });
    expect(
      await screen.findByText(
        /date of birth so the right options can be shown/,
      ),
    ).toBeTruthy();
    expect(screen.getByText("Add date of birth")).toBeTruthy();
  });
});

describe("every line the API can send has words in three languages", () => {
  const unconfirmed = (key: string): PlanStep => ({
    key: "stack.ask_desk",
    confirmed: false,
    params: { about: key },
    source: [],
    checkAt: [],
  });
  const names = Object.keys(en.stack.steps).filter(
    (n) =>
      n !== "out_of_scope" &&
      n !== "copay_note" &&
      n !== "no_cover_for_private_room" &&
      n !== "use_private_policy",
  );

  it.each(["en", "hi", "mr"])(
    "%s: rule-backed lines have a topic to ask about",
    async (lang) => {
      await i18n.changeLanguage(lang);
      const t = i18n.t.bind(i18n);
      for (const name of names) {
        const text = stepText(t, unconfirmed(`stack.${name}`));
        expect({
          name,
          blank: text.trim() === "" || /stack\./.test(text),
        }).toEqual({ name, blank: false });
      }
    },
  );

  it("names a step from its key, or from what an unconfirmed one is about", () => {
    expect(
      stepName({
        key: "stack.get_preauth",
        confirmed: true,
        params: {},
        source: [],
        checkAt: [],
      }),
    ).toBe("get_preauth");
    expect(stepName(unconfirmed("stack.get_preauth"))).toBe("get_preauth");
  });
});
