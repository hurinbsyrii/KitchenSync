import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import InventoryTabs from "@/components/inventory-tabs";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import WasteReductionRecommendations from "@/components/waste-reduction-recommendations";
import { protectPage } from "@/lib/backend/server";
import { createClient } from "@/lib/supabase/server";
import { formatUnitDisplay } from "@/lib/units";
import { localDate } from "@/lib/inventory";
import "../../employees/new/employee.css";
import "../../ingredient/setup/setup.css";
import "./waste-history.css";

export const metadata: Metadata = { title: "Waste History | KitchenSync" };

type WasteRecord = {
  id: string;
  ingredient_name: string;
  batch_id: string;
  quantity: number;
  unit: string;
  reason: string | null;
  recorded_at: string;
  recorded_by: string | null;
};

const pageSize = 25;
const historyPath = "/inventory/waste-history";
const filterDate = z.iso.date();
const recordedDate = new Intl.DateTimeFormat("en-MY", {
  dateStyle: "medium",
  timeZone: "Asia/Kuala_Lumpur",
});
const recordedTime = new Intl.DateTimeFormat("en-MY", {
  timeStyle: "short",
  timeZone: "Asia/Kuala_Lumpur",
});
const quantity = new Intl.NumberFormat("en-MY", { maximumFractionDigits: 4 });

export default async function WasteHistory({
  searchParams,
}: {
  searchParams: Promise<{
    page?: string;
    ingredient?: string;
    reason?: string;
    from?: string;
    to?: string;
  }>;
}) {
  await protectPage();
  const params = await searchParams;
  const { page } = params;
  const ingredient =
    typeof params.ingredient === "string"
      ? params.ingredient.trim().slice(0, 120)
      : "";
  const reason =
    typeof params.reason === "string" ? params.reason.trim().slice(0, 500) : "";
  const from = filterDate.safeParse(params.from).data ?? "";
  const to = filterDate.safeParse(params.to).data ?? "";
  const dateError =
    (params.from && !from) || (params.to && !to)
      ? "Enter a valid date."
      : from && to && from > to
        ? "The end date must be on or after the start date."
        : "";
  const hasFilters = Boolean(ingredient || reason || from || to);
  const requestedPage =
    typeof page === "string" && /^\d+$/.test(page) ? Number(page) : 1;
  const currentPage =
    requestedPage >= 1 && requestedPage <= 2147483647 ? requestedPage : 1;
  const db = await createClient();
  const { data, error } = dateError
    ? { data: null, error: null }
    : hasFilters
      ? await db.rpc("ks_search_waste_history", {
          p_page: currentPage,
          p_ingredient: ingredient || null,
          p_reason: reason || null,
          p_from: from || null,
          p_to: to || null,
        })
      : await db.rpc("ks_waste_history", { p_page: currentPage });
  const records = (data ?? []) as WasteRecord[];
  const analysisRecords: WasteRecord[] = [];
  let analysisError: string | null = null;
  const today = localDate();
  const start = new Date(`${today}T12:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 29);
  const from30Days = start.toISOString().slice(0, 10);
  for (let historyPage = 1; historyPage <= 8; historyPage++) {
    const result = await db.rpc("ks_search_waste_history", {
      p_page: historyPage,
      p_ingredient: null,
      p_reason: null,
      p_from: from30Days,
      p_to: today,
    });
    if (result.error) {
      analysisError =
        result.error.code === "PGRST202"
          ? "AI waste history analysis needs the latest database migration."
          : "Could not load waste history for AI analysis.";
      break;
    }
    const pageRecords = (result.data ?? []) as WasteRecord[];
    analysisRecords.push(...pageRecords.slice(0, pageSize));
    if (pageRecords.length <= pageSize) break;
  }
  function pageHref(page: number) {
    const query = new URLSearchParams({ page: String(page) });
    for (const [name, value] of Object.entries({
      ingredient,
      reason,
      from,
      to,
    })) {
      if (value) query.set(name, value);
    }
    return `${historyPath}?${query}`;
  }

  return (
    <div className="inventory-workspace">
      <a className="inventory-skip" href="#inventory-main">
        Skip to main content
      </a>
      <WorkspaceSidebar active="inventory" />
      <div className="inventory-body">
        <header className="inventory-topbar">
          <div className="workspace-topbar-heading">
            <h1 className="workspace-topbar-title">Inventory</h1>
            <p className="workspace-topbar-subtitle">
              Review stock recorded as waste.
            </p>
          </div>
        </header>
        <main id="inventory-main" className="inventory-main">
          <InventoryTabs active="waste" />
          <form
            action={historyPath}
            className="waste-history-filters"
            role="search"
            aria-label="Filter waste history"
            key={JSON.stringify([ingredient, reason, from, to])}
          >
            <label>
              Ingredient
              <input
                type="search"
                name="ingredient"
                maxLength={120}
                placeholder="Search ingredients"
                defaultValue={ingredient}
              />
            </label>
            <label>
              Reason
              <input
                type="search"
                name="reason"
                maxLength={500}
                list="waste-history-reasons"
                placeholder="Any reason"
                defaultValue={reason}
              />
              <datalist id="waste-history-reasons">
                <option value="Expired" />
                <option value="Not recorded" />
              </datalist>
            </label>
            <label>
              From (MYT)
              <input type="date" name="from" defaultValue={from} />
            </label>
            <label>
              To (MYT)
              <input type="date" name="to" defaultValue={to} />
            </label>
            <div className="waste-history-filter-actions">
              <button type="submit" className="waste-history-filter-button">
                Apply filters
              </button>
              <WasteReductionRecommendations
                wasteRecords={analysisRecords}
                analysisError={analysisError}
              />
            </div>
          </form>
          <section className="waste-history-card" aria-label="Waste history">
            {dateError ? (
              <p role="alert">{dateError}</p>
            ) : error ? (
              <p role="alert">
                {error.code === "PGRST202"
                  ? "Waste History requires the latest database migration."
                  : "Could not load waste history."}
              </p>
            ) : records.length ? (
              <div
                className="waste-history-scroll"
                role="region"
                aria-label="Waste records"
                tabIndex={0}
              >
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Ingredient</th>
                      <th scope="col">Batch</th>
                      <th scope="col">Quantity</th>
                      <th scope="col">Reason</th>
                      <th scope="col">Recorded (MYT)</th>
                      <th scope="col">Recorded by</th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.slice(0, pageSize).map((record) => (
                      <tr key={record.id}>
                        <th scope="row">{record.ingredient_name}</th>
                        <td title={record.batch_id}>
                          <span className="waste-history-batch">
                            {record.batch_id.slice(-8)}
                          </span>
                        </td>
                        <td className="waste-history-quantity">
                          <strong>{quantity.format(record.quantity)}</strong>{" "}
                          <span>{formatUnitDisplay(record.unit)}</span>
                        </td>
                        <td>
                          {record.reason === "Expired" ? (
                            <span className="waste-history-expired">
                              Expired
                            </span>
                          ) : (
                            record.reason || (
                              <span className="waste-history-muted">
                                Not recorded
                              </span>
                            )
                          )}
                        </td>
                        <td>
                          <time
                            className="waste-history-recorded"
                            dateTime={record.recorded_at}
                          >
                            <span>
                              {recordedDate.format(
                                new Date(record.recorded_at),
                              )}
                            </span>
                            <span className="waste-history-muted">
                              {recordedTime.format(
                                new Date(record.recorded_at),
                              )}
                            </span>
                          </time>
                        </td>
                        <td>{record.recorded_by || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>
                {hasFilters
                  ? "No waste records match these filters."
                  : currentPage === 1
                    ? "No waste has been recorded yet."
                    : "No waste records on this page."}
              </p>
            )}
            {!dateError &&
              !error &&
              (currentPage > 1 || records.length > pageSize) && (
                <nav
                  className="waste-history-pages"
                  aria-label="Waste history pages"
                >
                  {currentPage > 1 && (
                    <Link href={pageHref(currentPage - 1)}>Newer</Link>
                  )}
                  <span>Page {currentPage}</span>
                  {records.length > pageSize && (
                    <Link href={pageHref(currentPage + 1)}>Older</Link>
                  )}
                </nav>
              )}
          </section>
        </main>
      </div>
    </div>
  );
}
