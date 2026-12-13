import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { useApp } from "../AppProvider";
import { type BusinessDetails, type SaleDetail, loadBusiness, loadSale } from "./loadSale";

/** One sale and the business details for its receipt, reloaded on focus. */
export function useSale(saleId: string | undefined) {
  const { repo } = useApp();
  const [sale, setSale] = useState<SaleDetail | null | undefined>(undefined);
  const [business, setBusiness] = useState<BusinessDetails | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!saleId) return setSale(null);
    try {
      const [s, b] = await Promise.all([loadSale(repo, saleId), loadBusiness(repo)]);
      setSale(s);
      setBusiness(b);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [repo, saleId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return { sale, business, error, reload: load };
}
