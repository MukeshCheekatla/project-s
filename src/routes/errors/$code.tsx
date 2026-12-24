import { createFileRoute } from "@tanstack/react-router"

import { ErrorPage, parseErrorCode } from "@/components/route-error"

/** Gallery of every way the internet can say no. Visit /errors/404, /errors/500, ... */
export const Route = createFileRoute("/errors/$code")({
  head: ({ params }) => ({
    meta: [
      { title: `${params.code} \u2014 Project S` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ErrorCodePage,
})

function ErrorCodePage() {
  const { code } = Route.useParams()
  return <ErrorPage code={parseErrorCode(code) ?? 404} />
}
