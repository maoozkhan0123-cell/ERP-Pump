# Industry dashboard browser review

Public test preview: https://kai-reload-book-bride.trycloudflare.com  
Final Next.js build ID: `Gos1t52XmVlHqWfBrlelC`

The screenshots below were captured in headless Chrome against the public tunnel using the isolated preview account and preview database. The before captures show the previous generic dashboard. The after captures show the four dedicated dashboards. The review account has access only to the preview data; the live API rejects its login.

| Business | Before | After | Visible change |
| --- | --- | --- | --- |
| Auto parts | [Previous dashboard](../local-reports/screenshots-industry-before/auto-parts-desktop.png) | [Wholesale dashboard](../local-reports/screenshots-industry-after/auto-parts-desktop.png) | Wholesale orders, reorder stock, customer balances, product sales, purchase pipeline |
| Asphalt plant | [Previous dashboard](../local-reports/screenshots-industry-before/asphalt-plant-desktop.png) | [Production dashboard](../local-reports/screenshots-industry-after/asphalt-plant-desktop.png) | Throughput, batch status, raw material use, cost per ton, dispatch queue |
| Contractor | [Previous dashboard](../local-reports/screenshots-industry-before/contractor-desktop.png) | [Project dashboard](../local-reports/screenshots-industry-after/contractor-desktop.png) | Project progress, budget versus actual, billing, collections, billed margin |
| Petrol pump | [Previous dashboard](../local-reports/screenshots-industry-before/pump-dashboard-desktop.png) | [Fuel dashboard](../local-reports/screenshots-industry-after/pump-dashboard-desktop.png) | Cash reconciliation and financial position added alongside sales, tanks and shifts |

The public build manifest returned HTTP 200 for the exact build ID above. Browser capture confirmed no page-level horizontal overflow in the captured views and opened the auto parts order form and contractor progress form. The public API checks confirmed the company ID on each dashboard and each company-owned result. Order status updates do not post ledger or stock changes. Project progress updates do not alter billing or cost. The isolated backend test covers cross-company access, foreign item rejection, and unchanged accounting and stock after order completion.

The capture script records additional screenshots for the pump at 1920, 1024, 768 and 390 pixels under `local-reports/screenshots-industry-after`. The screenshot set is evidence for the preview state; it is not a claim that every ERP workflow was manually exercised in the browser.
