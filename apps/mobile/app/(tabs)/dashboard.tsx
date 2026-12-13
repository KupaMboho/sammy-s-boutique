import {
  type OutstandingTotals,
  PAYMENT_METHOD_LABELS,
  type Period,
  type PeriodKind,
  type Report,
  type StockProduct,
  costNote,
  divideRounded,
  formatPercentBp,
  formatPeriod,
  formatUsd,
  makePeriod,
  periodFor,
  slowMovers,
  summaryRows,
} from "@sammys/core";
import { useFocusEffect, useRouter } from "expo-router";
import { type ReactNode, useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { space } from "@sammys/ui";
import { MoneyRow } from "../../components/MoneyRow";
import { TrendChart } from "../../components/TrendChart";
import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { EmptyState } from "../../components/ui/EmptyState";
import { Screen } from "../../components/ui/Screen";
import { Segmented } from "../../components/ui/Segmented";
import { Text } from "../../components/ui/Text";
import { TextField } from "../../components/ui/TextField";
import { useApp } from "../../lib/AppProvider";
import { loadOutstanding, loadReport, loadStockProducts } from "../../lib/reports/loadReport";
import { todayInHarare } from "../../lib/settings/fx";

type Choice = PeriodKind | "custom";
type Best = "units" | "profit";
type SlowDays = "30" | "60" | "90";

/** How Sammy is doing: sales, profit, best sellers, slow stock (ADR-015). */
export default function DashboardScreen() {
  const { repo } = useApp();
  const router = useRouter();
  const [choice, setChoice] = useState<Choice>("today");
  const [custom, setCustom] = useState<{ from: string; to: string }>(() => {
    const p = periodFor("month", todayInHarare());
    return { from: p.from, to: p.to };
  });
  const [customError, setCustomError] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>(() => periodFor("today", todayInHarare()));
  const [report, setReport] = useState<Report | null>(null);
  const [stock, setStock] = useState<readonly StockProduct[]>([]);
  const [owed, setOwed] = useState<OutstandingTotals>({ creditCents: 0, laybyCents: 0 });
  const [error, setError] = useState<string | null>(null);
  const [best, setBest] = useState<Best>("profit");
  const [slowDays, setSlowDays] = useState<SlowDays>("30");

  const load = useCallback(
    async (p: Period) => {
      try {
        const [r, s, o] = await Promise.all([
          loadReport(repo, p),
          loadStockProducts(repo),
          loadOutstanding(repo),
        ]);
        setReport(r);
        setStock(s);
        setOwed(o);
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [repo],
  );

  useFocusEffect(
    useCallback(() => {
      load(period);
    }, [load, period]),
  );

  const choose = (c: Choice) => {
    setChoice(c);
    if (c !== "custom") setPeriod(periodFor(c, todayInHarare()));
  };

  const applyCustom = () => {
    try {
      setPeriod(makePeriod(custom.from.trim(), custom.to.trim()));
      setCustomError(null);
    } catch (e) {
      setCustomError(e instanceof Error ? e.message : String(e));
    }
  };

  const r = report;
  const quiet = r !== null && r.salesCount === 0 && r.refundsCents === 0;
  const note = r ? costNote(r) : null;
  const slow = slowMovers(stock, todayInHarare(), Number(slowDays));
  const slowValue = slow.reduce((s, p) => s + p.valueCents, 0);
  const mixTotal = r?.paymentMix.reduce((s, m) => s + m.amountCents, 0) ?? 0;
  const bestList = r ? (best === "units" ? r.bestByUnits : r.bestByProfit) : [];

  return (
    <Screen title="Dashboard">
      <Segmented
        label="Period"
        options={[
          { value: "today", label: "Today" },
          { value: "week", label: "Week" },
          { value: "month", label: "Month" },
          { value: "custom", label: "Custom" },
        ]}
        value={choice}
        onChange={choose}
      />
      {choice === "custom" ? (
        <Card style={styles.group}>
          <View style={styles.pair}>
            <View style={styles.flex}>
              <TextField
                label="From"
                value={custom.from}
                onChangeText={(t) => setCustom({ ...custom, from: t })}
                placeholder="2026-12-01"
              />
            </View>
            <View style={styles.flex}>
              <TextField
                label="To"
                value={custom.to}
                onChangeText={(t) => setCustom({ ...custom, to: t })}
                placeholder="2026-12-31"
              />
            </View>
          </View>
          {customError ? <Banner tone="danger" title={customError} /> : null}
          <Button label="Show" variant="secondary" onPress={applyCustom} />
        </Card>
      ) : null}
      <Text tone="secondary">{formatPeriod(period)}</Text>

      {error ? <Banner tone="danger" title="Couldn't load your numbers" message={error} /> : null}

      {r && quiet ? (
        <Card>
          <EmptyState
            title="No sales in this period"
            message="Pick a longer period, or come back after your next sale."
          />
        </Card>
      ) : null}

      {r && !quiet ? (
        <>
          <View style={styles.tiles}>
            <Tile label="Revenue" value={formatUsd(r.revenueCents)} />
            <Tile
              label="Gross profit"
              value={formatUsd(r.grossProfitCents)}
              detail={r.marginBp === null ? undefined : `${formatPercentBp(r.marginBp)} margin`}
            />
            <Tile label="Net profit" value={formatUsd(r.netProfitCents)} detail="after expenses" />
            <Tile
              label="Sales"
              value={String(r.salesCount)}
              detail={`average ${formatUsd(r.averageSaleCents)}`}
            />
          </View>
          {note ? <Banner tone="warning" title="Some costs are estimates" message={note} /> : null}

          <Card style={styles.group}>
            {summaryRows(r).map((row) => (
              <MoneyRow key={row.label} label={row.label} value={row.value} strong={row.strong} />
            ))}
          </Card>

          {r.daily.length > 1 ? (
            <Section title="DAILY SALES">
              <TrendChart days={r.daily} />
            </Section>
          ) : null}

          <Section title="BEST SELLERS">
            <Segmented
              label="Rank by"
              options={[
                { value: "profit", label: "Profit" },
                { value: "units", label: "Units" },
              ]}
              value={best}
              onChange={setBest}
            />
            {bestList.length === 0 ? <Text tone="secondary">Nothing sold yet.</Text> : null}
            {bestList.map((p, i) => (
              <MoneyRow
                key={p.productId}
                label={`${i + 1}. ${p.name}`}
                value={best === "units" ? `${p.units} sold` : formatUsd(p.profitCents)}
              />
            ))}
          </Section>

          <Section title="PROFIT BY CATEGORY">
            {r.categories.map((c) => (
              <MoneyRow
                key={c.categoryName}
                label={`${c.categoryName} (${c.units})`}
                value={formatUsd(c.profitCents)}
              />
            ))}
          </Section>

          <Section title="PROFIT BY PRODUCT">
            {r.products.map((p) => (
              <View key={p.productId} style={styles.productRow}>
                <MoneyRow label={p.name} value={formatUsd(p.profitCents)} />
                <Text variant="caption" tone="secondary">
                  {p.units} sold · {formatUsd(p.revenueCents)} in · {formatUsd(p.cogsCents)} cost
                </Text>
              </View>
            ))}
          </Section>

          {r.paymentMix.length > 0 ? (
            <Section title="HOW CUSTOMERS PAID">
              {r.paymentMix.map((m) => (
                <MoneyRow
                  key={m.method}
                  label={
                    mixTotal > 0
                      ? `${PAYMENT_METHOD_LABELS[m.method]} (${formatPercentBp(
                          divideRounded(m.amountCents * 10_000, mixTotal),
                        )})`
                      : PAYMENT_METHOD_LABELS[m.method]
                  }
                  value={formatUsd(m.amountCents)}
                />
              ))}
            </Section>
          ) : null}

          {r.topCustomers.length > 0 ? (
            <Section title="TOP CUSTOMERS">
              {r.topCustomers.map((c) => (
                <MoneyRow
                  key={c.customerId}
                  label={`${c.name} (${c.salesCount})`}
                  value={formatUsd(c.revenueCents)}
                />
              ))}
            </Section>
          ) : null}
        </>
      ) : null}

      <Section title="SLOW MOVERS">
        <Segmented
          label="Not sold in"
          options={[
            { value: "30", label: "30 days" },
            { value: "60", label: "60 days" },
            { value: "90", label: "90 days" },
          ]}
          value={slowDays}
          onChange={setSlowDays}
        />
        {slow.length === 0 ? (
          <Text tone="secondary">Everything in stock has sold recently.</Text>
        ) : (
          <>
            <Text tone="secondary">
              {slow.length} product{slow.length === 1 ? "" : "s"}, {formatUsd(slowValue)} tied up at
              cost
            </Text>
            {slow.map((p) => (
              <MoneyRow
                key={p.productId}
                label={`${p.name} (${p.onHand})`}
                value={p.costKnown ? formatUsd(p.valueCents) : "cost unknown"}
              />
            ))}
          </>
        )}
      </Section>

      {owed.creditCents + owed.laybyCents > 0 ? (
        <Section title="STILL OWED TO YOU">
          <MoneyRow label="Credit sales" value={formatUsd(owed.creditCents)} />
          <MoneyRow label="Lay-bys" value={formatUsd(owed.laybyCents)} />
        </Section>
      ) : null}

      <View style={styles.pair}>
        <Button
          label="Cash-up"
          variant="secondary"
          onPress={() => router.push("/cash-up")}
          style={styles.flex}
        />
        <Button
          label="Reports & export"
          variant="secondary"
          onPress={() => router.push("/reports")}
          style={styles.flex}
        />
      </View>
    </Screen>
  );
}

function Tile({
  label,
  value,
  detail,
}: {
  readonly label: string;
  readonly value: string;
  readonly detail?: string;
}) {
  return (
    <Card style={styles.tile}>
      <Text variant="label" tone="secondary">
        {label}
      </Text>
      <Text variant="title">{value}</Text>
      {detail ? (
        <Text variant="caption" tone="secondary">
          {detail}
        </Text>
      ) : null}
    </Card>
  );
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <>
      <Text variant="label" tone="secondary" accessibilityRole="header">
        {title}
      </Text>
      <Card style={styles.group}>{children}</Card>
    </>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  tile: { flexGrow: 1, flexBasis: "45%", gap: space.xxs },
  group: { gap: space.sm },
  pair: { flexDirection: "row", gap: space.sm },
  flex: { flex: 1 },
  productRow: { gap: space.xxs },
});
