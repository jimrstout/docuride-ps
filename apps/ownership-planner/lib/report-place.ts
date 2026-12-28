// app/lib/report-place.ts
//
// Tells Report a Problem (the button on the app bar, public/docuride-switcher.js)
// where the person is, so the form can fill in the page and the store. The
// same file is in every DocuRide app built with React; keep them identical.
//
//   useReportPage("A/P Statements")            the page's name, as people know it
//   useReportStore(store?.name, store?.id)     the store on screen
//
//   <ReportPlace page="Board" store={store} />   both, where a hook can't go
//
// Call them wherever the answer is known; each keeps its own half. Leave the
// store out when the page covers several: the form then asks. Never put a
// customer's name or details in the page's name: it is emailed.

import { useEffect } from "react";

type Place = { page?: string; store?: string; storeId?: string };
const place = (): Place => {
  const w = window as unknown as { DocuRidePlace?: Place };
  return (w.DocuRidePlace ??= {});
};

export function useReportPage(page: string | null | undefined): void {
  useEffect(() => {
    if (!page) return;
    place().page = page;
    return () => {
      if (place().page === page) delete place().page;
    };
  }, [page]);
}

export function useReportStore(name: string | null | undefined, id?: string | null): void {
  useEffect(() => {
    if (!name) return;
    const p = place();
    p.store = name;
    p.storeId = id || undefined;
    return () => {
      if (place().store !== name) return;
      delete place().store;
      delete place().storeId;
    };
  }, [name, id]);
}

/** The same, as an element that draws nothing, for a screen that knows its place only after an early return. */
export function ReportPlace({ page, store }: { page?: string | null; store?: { id?: string; name: string } | null }): null {
  useReportPage(page);
  useReportStore(store?.name, store?.id);
  return null;
}
