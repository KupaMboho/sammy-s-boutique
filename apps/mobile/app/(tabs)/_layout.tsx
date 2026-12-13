import { Tabs } from "expo-router";
import { fontSize, semantic, tapTarget } from "@sammys/ui";
import { TabIcon } from "../../components/TabIcon";

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: semantic.primary,
        tabBarInactiveTintColor: semantic.textSecondary,
        tabBarLabelStyle: { fontSize: fontSize.xs },
        tabBarStyle: {
          minHeight: tapTarget.primary,
          backgroundColor: semantic.background,
          borderTopColor: semantic.border,
        },
      }}
    >
      <Tabs.Screen
        name="sell"
        options={{
          title: "Sell",
          tabBarIcon: ({ color }) => <TabIcon name="sell" color={color} />,
        }}
      />
      <Tabs.Screen
        name="sales"
        options={{
          title: "Sales",
          tabBarIcon: ({ color }) => <TabIcon name="sales" color={color} />,
        }}
      />
      <Tabs.Screen
        name="stock"
        options={{
          title: "Stock",
          tabBarIcon: ({ color }) => <TabIcon name="stock" color={color} />,
        }}
      />
      <Tabs.Screen
        name="dashboard"
        options={{
          title: "Dashboard",
          tabBarIcon: ({ color }) => <TabIcon name="dashboard" color={color} />,
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: "More",
          tabBarIcon: ({ color }) => <TabIcon name="more" color={color} />,
        }}
      />
    </Tabs>
  );
}
