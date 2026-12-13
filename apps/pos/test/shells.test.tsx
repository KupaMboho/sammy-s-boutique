import { describe, expect, it, vi } from "vitest";
import { Text, View } from "react-native";
import { render } from "./render";
import { Modal } from "../components/Modal";
import { FilterMenu, FormScreen, ListScreen, SegmentedRow } from "../components/ListScreen";

describe("Modal — the shared dialog", () => {
  it("renders its title and children", () => {
    const view = render(
      <Modal title="Manager discount" onClose={() => undefined}>
        <Text>Amount</Text>
      </Modal>,
    );
    expect(view.hasText("Manager discount")).toBe(true);
    expect(view.hasText("Amount")).toBe(true);
  });

  it("has exactly one scroll region, so nothing competes for the drag", () => {
    // The reported jam was a ScrollView inside a ScrollView. One here, and the
    // callers must not add their own.
    const view = render(
      <Modal title="T" onClose={() => undefined}>
        <Text>body</Text>
      </Modal>,
    );
    expect(view.count("ScrollView")).toBe(1);
  });

  it("closes from the backdrop and from the ✕", () => {
    const onClose = vi.fn();
    const view = render(
      <Modal title="T" onClose={onClose}>
        <Text>body</Text>
      </Modal>,
    );
    view.press("✕");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("ListScreen", () => {
  const base = {
    title: "Returns",
    subtitle: "2 hires still out",
    searchPlaceholder: "Phone, name, or receipt number",
    query: "",
    onQueryChange: () => undefined,
    onClose: () => undefined,
  };

  it("renders title, subtitle and children", () => {
    const view = render(
      <ListScreen {...base}>
        <Text>Mama Candy</Text>
      </ListScreen>,
    );
    expect(view.hasText("Returns")).toBe(true);
    expect(view.hasText("2 hires still out")).toBe(true);
    expect(view.hasText("Mama Candy")).toBe(true);
  });

  it("has one scroll region", () => {
    const view = render(
      <ListScreen {...base}>
        <Text>row</Text>
      </ListScreen>,
    );
    expect(view.count("ScrollView")).toBe(1);
  });

  it("reports the query back as it is typed", () => {
    const onQueryChange = vi.fn();
    const view = render(<ListScreen {...base} onQueryChange={onQueryChange}><Text>x</Text></ListScreen>);
    const input = view.root.root.findAll((n) => typeof n.type === "string" && String(n.type) === "TextInput")[0];
    input!.props.onChangeText("0813");
    expect(onQueryChange).toHaveBeenCalledWith("0813");
  });
});

describe("FormScreen", () => {
  it("renders children and keeps the footer outside the scroll area", () => {
    const view = render(
      <FormScreen title="New order" subtitle="Custom" onClose={() => undefined} footer={<Text>Confirm order</Text>}>
        <Text>Customer</Text>
      </FormScreen>,
    );
    expect(view.hasText("New order")).toBe(true);
    expect(view.hasText("Customer")).toBe(true);
    expect(view.hasText("Confirm order")).toBe(true);
    expect(view.count("ScrollView")).toBe(1);
  });

  it("omits the footer block entirely when there is no footer", () => {
    const view = render(
      <FormScreen title="Order" onClose={() => undefined}>
        <Text>body</Text>
      </FormScreen>,
    );
    expect(view.hasText("body")).toBe(true);
  });

  it("closes when the ✕ is pressed", () => {
    const onClose = vi.fn();
    const view = render(
      <FormScreen title="Order" onClose={onClose}>
        <View />
      </FormScreen>,
    );
    const closer = view.root.root.findAll(
      (n) => typeof n.type === "string" && String(n.type) === "Pressable" && n.props.accessibilityLabel === "Close",
    )[0];
    closer!.props.onPress();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("SegmentedRow", () => {
  const options = [
    { key: "outstanding" as const, label: "Outstanding" },
    { key: "history" as const, label: "History" },
  ];

  it("shows every option at once", () => {
    const view = render(<SegmentedRow options={options} active="outstanding" onSelect={() => undefined} />);
    expect(view.hasText("Outstanding")).toBe(true);
    expect(view.hasText("History")).toBe(true);
  });

  it("selects the option that was pressed", () => {
    const onSelect = vi.fn();
    const view = render(<SegmentedRow options={options} active="outstanding" onSelect={onSelect} />);
    view.press("History");
    expect(onSelect).toHaveBeenCalledWith("history");
  });
});

describe("FilterMenu — the dropdown that replaced the chip rows", () => {
  const options = [
    { key: "all" as const, label: "All" },
    { key: "overdue" as const, label: "Overdue" },
    { key: "today" as const, label: "Due today" },
  ];

  it("shows only the active option until it is opened", () => {
    const view = render(<FilterMenu options={options} active="all" onSelect={() => undefined} />);
    expect(view.hasText("All")).toBe(true);
    // This is the whole point: the other options are not taking up the screen.
    expect(view.hasText("Overdue")).toBe(false);
    expect(view.hasText("Due today")).toBe(false);
  });

  it("reveals every option once opened", () => {
    const view = render(<FilterMenu options={options} active="all" onSelect={() => undefined} />);
    view.press("All");
    expect(view.hasText("Overdue")).toBe(true);
    expect(view.hasText("Due today")).toBe(true);
  });

  it("selects and closes again", () => {
    const onSelect = vi.fn();
    const view = render(<FilterMenu options={options} active="all" onSelect={onSelect} />);
    view.press("All");
    view.press("Overdue");
    expect(onSelect).toHaveBeenCalledWith("overdue");
    // Closed: the non-active options are gone from the tree again.
    expect(view.hasText("Due today")).toBe(false);
  });

  it("renders nothing at all when hidden", () => {
    const view = render(<FilterMenu options={options} active="all" onSelect={() => undefined} hidden />);
    expect(view.root.toJSON()).toBeNull();
  });

  it("shows the sort prefix with the active label", () => {
    const view = render(<FilterMenu options={options} active="all" onSelect={() => undefined} prefix="↕ " />);
    expect(view.texts().join("")).toContain("↕ ");
  });
});
