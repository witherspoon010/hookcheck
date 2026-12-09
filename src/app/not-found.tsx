import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md space-y-3 pt-16 text-center">
      <h1 className="text-2xl font-semibold">Project not found</h1>
      <p className="text-zinc-400">The link may be wrong or the project was deleted.</p>
      <Link href="/" className="inline-block text-sm text-zinc-300 underline underline-offset-4">
        Create a project
      </Link>
    </div>
  );
}
