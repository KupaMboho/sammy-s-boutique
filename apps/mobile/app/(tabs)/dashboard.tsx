import { Card } from "../../components/ui/Card";
import { EmptyState } from "../../components/ui/EmptyState";
import { Screen } from "../../components/ui/Screen";

export default function DashboardScreen() {
  return (
    <Screen title="Dashboard">
      <Card>
        <EmptyState
          title="Your numbers will show here"
          message="Once you start selling, this is where you'll see revenue, profit, best sellers, slow movers and what to restock."
        />
      </Card>
    </Screen>
  );
}
