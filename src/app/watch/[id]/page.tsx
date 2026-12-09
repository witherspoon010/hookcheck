import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getProject } from "@/lib/db";
import { WatchClient } from "@/components/WatchClient";

export default function WatchPage({ params }: PageProps<"/watch/[id]">) {
  return (
    <Suspense fallback={<div className="aspect-video w-full animate-pulse rounded-2xl bg-zinc-900" />}>
      <Watch params={params} />
    </Suspense>
  );
}

async function Watch({ params }: { params: PageProps<"/watch/[id]">["params"] }) {
  await connection();
  const { id } = await params;
  const project = await getProject(id);
  if (!project) notFound();
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{project.title}</h1>
        <p className="text-sm text-zinc-500">Tap how you feel, when you feel it. No need to pause.</p>
      </div>
      <WatchClient
        projectId={project.id}
        provider={project.provider}
        videoId={project.videoId}
        videoHash={project.videoHash}
      />
    </div>
  );
}
