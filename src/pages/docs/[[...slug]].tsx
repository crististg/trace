import type { GetStaticPropsContext, InferGetStaticPropsType } from "next";
import Head from "next/head";
import { DocsArticle, PageTools } from "@/components/docs/DocsArticle";
import { Contents, DocsHeader, GuideLinks, GuidePager } from "@/components/docs/DocsNavigation";
import { guides } from "@/lib/docs";
import { readDocs } from "@/server/docs";

export function getStaticPaths() {
  return {
    paths: guides.map(({ slug }) => ({ params: { slug: slug ? [slug] : [] } })),
    fallback: false,
  };
}

export async function getStaticProps({ params }: GetStaticPropsContext<{ slug: string[] }>) {
  return { props: await readDocs(params?.slug?.[0] ?? "") };
}

export default function Docs({ current, page, index, agents }: InferGetStaticPropsType<typeof getStaticProps>) {
  const active = guides[current];
  return (
    <div className="docs">
      <Head>
        <title>{current ? `${page.title} · TRACE Docs` : "TRACE Docs · agentexperience SDK"}</title>
      </Head>
      <DocsHeader active={active} index={index} />
      <div className="docs-layout">
        <aside className="docs-sidebar">
          <GuideLinks active={active} />
        </aside>
        <main key={active.slug}>
          <DocsArticle page={page} overview={!active.slug} />
          <GuidePager current={current} />
        </main>
        <aside className="docs-rail">
          <Contents sections={page.sections} />
          <PageTools page={page} agents={agents} />
        </aside>
      </div>
    </div>
  );
}
