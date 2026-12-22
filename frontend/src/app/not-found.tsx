import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F5F8FC] px-4">
      <div className="w-full max-w-md rounded-2xl border border-[#DCE5F0] bg-white p-8 text-center shadow-sm">
        <p className="text-xs font-bold uppercase tracking-wider text-[#1A54EB]">
          Page Not Found
        </p>
        <h2 className="mt-2 text-xl font-bold text-[#071C26]">
          We couldn&apos;t find that page
        </h2>
        <p className="mt-2 text-sm text-[#546B7A]">
          The requested page does not exist or may have been moved.
        </p>
        <Link
          href="/dashboard"
          className="mt-6 inline-flex rounded-xl bg-[#1A54EB] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1546C7]"
        >
          Back to Dashboard
        </Link>
      </div>
    </div>
  );
}
