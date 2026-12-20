import { createFileRoute, Outlet } from '@tanstack/react-router';

/**
 * The Appraisals section is a layout, not a page: /appraisals shows the list through the index route, and
 * /appraisals/<id> shows one review through the child route. Without this Outlet the child's loader still ran
 * (the review was fetched) but the list was drawn in its place, so a review could never be opened.
 */
export const Route = createFileRoute('/_app/appraisals')({
  head: () => ({ meta: [{ title: 'Appraisals · D3 FOH' }] }),
  component: AppraisalsLayout,
});

function AppraisalsLayout() {
  return <Outlet />;
}
