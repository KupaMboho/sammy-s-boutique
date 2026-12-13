import {
  BarChart3,
  BookOpen,
  Boxes,
  SlidersHorizontal,
  Workflow,
  CalendarCheck,
  Building2,
  ClipboardList,
  GraduationCap,
  Layers,
  LayoutDashboard,
  Package,
  Settings,
  Shirt,
  ArrowLeftRight,
  Tag,
  Tags,
  Upload,
  Users,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  readonly label: string;
  readonly to: string;
  readonly icon: LucideIcon;
}

/** Single source for both Shell.tsx's grouped sidebar and TopBar.tsx's
 * nav-jump search — kept in one file rather than Shell.tsx exporting it and
 * TopBar.tsx importing it back, which would make the two components
 * circularly import each other. */
export interface NavSection {
  readonly label: string;
  /** Shown beside the group when it is collapsed, so a shut group is still scannable. */
  readonly icon: LucideIcon;
  readonly items: readonly NavItem[];
}

/**
 * Grouped, and collapsible in the sidebar.
 *
 * Fifteen links and six headings were on screen at once, which is more than
 * anyone reads — the list became a wall to scroll past rather than something to
 * navigate. A group with a single item is rendered as a plain link instead:
 * wrapping one destination in a disclosure only adds a click.
 */
export const NAV_SECTIONS: NavSection[] = [
  { label: "Overview",
    icon: LayoutDashboard, items: [{ label: "Dashboard", to: "/", icon: LayoutDashboard }] },
  {
    label: "Catalogue",
    icon: Boxes,
    items: [
      { label: "Categories", to: "/categories", icon: Tags },
      { label: "Products", to: "/products", icon: Package },
      { label: "Stock", to: "/stock", icon: Warehouse },
      { label: "Transfers", to: "/transfers", icon: ArrowLeftRight },
      { label: "Pricing", to: "/pricing", icon: Tag },
    ],
  },
  {
    label: "Reference",
    icon: BookOpen,
    items: [
      { label: "Branches", to: "/branches", icon: Building2 },
      { label: "Institutions", to: "/institutions", icon: GraduationCap },
      { label: "Price groups", to: "/price-groups", icon: Layers },
    ],
  },
  {
    label: "Operations",
    icon: Workflow,
    items: [
      { label: "Hires", to: "/hires", icon: Shirt },
      { label: "Reservations", to: "/reservations", icon: CalendarCheck },
      { label: "Orders", to: "/orders", icon: ClipboardList },
    ],
  },
  { label: "Reports",
    icon: BarChart3, items: [{ label: "Reports", to: "/reports/sales", icon: BarChart3 }] },
  {
    label: "Settings",
    icon: SlidersHorizontal,
    items: [
      { label: "Staff", to: "/staff", icon: Users },
      { label: "Policies", to: "/hire-settings", icon: Settings },
      { label: "CSV Import", to: "/import", icon: Upload },
    ],
  },
];

export const NAV_ITEMS: readonly NavItem[] = NAV_SECTIONS.flatMap((section) => section.items);
