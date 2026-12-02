// Resource endpoints must return files, never a page loader's ordinary data object.
// Delegate first so the source loader still owns authentication, roles and shop scope.
export function adminExportLoader(pageLoader) {
  return async args => {
    const response = await pageLoader(args);
    if (!(response instanceof Response) || response.status === 200 && !/^attachment(?:;|$)/i.test(response.headers.get("Content-Disposition") || "")) {
      throw new Response("Choose a valid export from the app.", { status: 400, headers: { "Cache-Control": "private, no-store" } });
    }
    return response;
  };
}
