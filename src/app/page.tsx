import { CreateProjectForm } from "@/components/CreateProjectForm";

export default function Home() {
  return (
    <div className="mx-auto max-w-xl space-y-8 pt-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Find where your cut loses people.</h1>
        <p className="text-zinc-400">
          Paste an unlisted YouTube or Vimeo link. Viewers tap reactions while they watch, and you get a
          timeline of where they were hooked, bored, or confused.
        </p>
      </div>
      <CreateProjectForm />
    </div>
  );
}
