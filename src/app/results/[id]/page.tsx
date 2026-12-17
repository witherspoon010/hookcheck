import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getProjectByResultsId, getResults } from "@/lib/db";
import { ResultsClient } from "@/components/ResultsClient";

export default function ResultsPage({ params }: PageProps<"/results/[id]">) {
  return (
    <Suspense fallback={<div className="aspect-video w-full animate-pulse rounded-2xl bg-zinc-900" />}>
      <Results params={params} />
    </Suspense>
  );
}

async function Results({ params }: { params: PageProps<"/results/[id]">["params"] }) {
  await connection();
  const { id } = await params;
  const project = await getProjectByResultsId(id);
  if (!project) notFound();
  const { reactions, viewers } = await getResults(project.id);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-xs uppercase tracking-wide text-zinc-500">Results</p>
          <h1 className="text-2xl font-semibold tracking-tight">{project.title}</h1>
        </div>
        <Link href={`/watch/${project.id}`} target="_blank" className="text-sm text-zinc-400 hover:text-zinc-200">
          Open viewer link ↗
        </Link>
      </div>
      <ResultsClient
        projectId={project.id}
        resultsId={project.resultsId}
        followupUrl={project.followupUrl}
        completionCode={project.completionCode}
        provider={project.provider}
        videoId={project.videoId}
        videoHash={project.videoHash}
        initialReactions={reactions}
        initialViewers={viewers}
      />
    </div>
  );
}
