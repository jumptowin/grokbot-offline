import * as Keychain from 'react-native-keychain';

const SERVICE = 'orbe.github.token';
export const REPO = 'jumptowin/grokbot-offline';
const API = 'https://api.github.com';

export type ReleaseInfo = {
  tag: string;
  versionCode: number | null;
  sha256: string | null;
  assetUrl: string | null;
  assetName: string | null;
};

export const parseReleaseNotes = (
  body: string,
): {versionCode: number | null; sha256: string | null} => {
  const code = body.match(/versionCode:\s*(\d+)/i);
  const sha = body.match(/sha256:\s*([a-f0-9]{64})/i);
  return {
    versionCode: code ? Number(code[1]) : null,
    sha256: sha ? sha[1].toLowerCase() : null,
  };
};

export const saveGithubToken = (token: string) =>
  Keychain.setGenericPassword('github', token.trim(), {service: SERVICE});

export const readGithubToken = async (): Promise<string | null> => {
  const result = await Keychain.getGenericPassword({service: SERVICE});
  return result ? result.password : null;
};

export const revokeGithubToken = () =>
  Keychain.resetGenericPassword({service: SERVICE});

export const startDeviceFlow = async (clientId: string) => {
  const response = await fetch('https://github.com/login/device/code', {
    method: 'POST',
    headers: {Accept: 'application/json', 'Content-Type': 'application/json'},
    body: JSON.stringify({client_id: clientId, scope: 'repo workflow'}),
  });
  if (!response.ok) {
    throw new Error(`Device flow ${response.status}`);
  }
  return (await response.json()) as {
    device_code: string;
    user_code: string;
    verification_uri: string;
    interval?: number;
  };
};

export const pollDeviceFlow = async (clientId: string, deviceCode: string) => {
  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {Accept: 'application/json', 'Content-Type': 'application/json'},
    body: JSON.stringify({
      client_id: clientId,
      device_code: deviceCode,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    }),
  });
  return (await response.json()) as {
    access_token?: string;
    error?: string;
  };
};

const gh = async (token: string, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'orbe-update-chat',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const json = text ? JSON.parse(text) : {};
  if (!response.ok) {
    throw new Error(json.message || `GitHub ${response.status}`);
  }
  return json;
};

export const createIssue = (token: string, title: string, body: string) =>
  gh(token, 'POST', `/repos/${REPO}/issues`, {title, body});

export const dispatchSelfUpdate = (token: string, requestText: string, ref = 'integrations') =>
  gh(token, 'POST', `/repos/${REPO}/actions/workflows/self-update.yml/dispatches`, {
    ref,
    inputs: {request_text: requestText, enable_ai_coder: 'false'},
  });

export const createBranch = async (token: string, name: string, from = 'main') => {
  const head = await gh(token, 'GET', `/repos/${REPO}/git/ref/heads/${from}`);
  await gh(token, 'POST', `/repos/${REPO}/git/refs`, {
    ref: `refs/heads/${name}`,
    sha: head.object.sha,
  });
  return head.object.sha as string;
};

export const deleteBranch = (token: string, name: string) =>
  gh(token, 'DELETE', `/repos/${REPO}/git/refs/heads/${encodeURIComponent(name)}`);

export const commitFiles = async (
  token: string,
  branch: string,
  message: string,
  files: {path: string; content: string}[],
) => {
  const ref = await gh(token, 'GET', `/repos/${REPO}/git/ref/heads/${branch}`);
  const parent = ref.object.sha as string;
  const commit = await gh(token, 'GET', `/repos/${REPO}/git/commits/${parent}`);
  const tree = [];
  for (const file of files) {
    const blob = await gh(token, 'POST', `/repos/${REPO}/git/blobs`, {
      content: file.content,
      encoding: 'utf-8',
    });
    tree.push({path: file.path, mode: '100644', type: 'blob', sha: blob.sha});
  }
  const nextTree = await gh(token, 'POST', `/repos/${REPO}/git/trees`, {
    base_tree: commit.tree.sha,
    tree,
  });
  const next = await gh(token, 'POST', `/repos/${REPO}/git/commits`, {
    message,
    tree: nextTree.sha,
    parents: [parent],
  });
  await gh(token, 'PATCH', `/repos/${REPO}/git/refs/heads/${branch}`, {sha: next.sha});
  return {commitSha: next.sha as string, parentSha: parent};
};

export const revertCommit = async (token: string, branch: string, parentSha: string) => {
  const parent = await gh(token, 'GET', `/repos/${REPO}/git/commits/${parentSha}`);
  const ref = await gh(token, 'GET', `/repos/${REPO}/git/ref/heads/${branch}`);
  const next = await gh(token, 'POST', `/repos/${REPO}/git/commits`, {
    message: `Revert update-chat ${parentSha.slice(0, 7)}`,
    tree: parent.tree.sha,
    parents: [ref.object.sha],
  });
  await gh(token, 'PATCH', `/repos/${REPO}/git/refs/heads/${branch}`, {sha: next.sha});
  return next.sha as string;
};

export const openPullRequest = (token: string, head: string, title: string, body: string) =>
  gh(token, 'POST', `/repos/${REPO}/pulls`, {title, head, base: 'main', body});

export const mergePullRequest = (token: string, number: number) =>
  gh(token, 'PUT', `/repos/${REPO}/pulls/${number}/merge`, {merge_method: 'merge'});

export const createRelease = (token: string, tag: string, name: string, body: string) =>
  gh(token, 'POST', `/repos/${REPO}/releases`, {tag_name: tag, name, body});

export const deleteRelease = async (token: string, id: number) => {
  const release = await gh(token, 'GET', `/repos/${REPO}/releases/${id}`);
  await gh(token, 'DELETE', `/repos/${REPO}/releases/${id}`);
  if (release.tag_name) {
    await gh(token, 'DELETE', `/repos/${REPO}/git/refs/tags/${release.tag_name}`).catch(() => undefined);
  }
};

export const getRun = (token: string, id: number) =>
  gh(token, 'GET', `/repos/${REPO}/actions/runs/${id}`);

export const getLatestRelease = async (token: string): Promise<ReleaseInfo> => {
  const release = await gh(token, 'GET', `/repos/${REPO}/releases/latest`);
  const notes = parseReleaseNotes(String(release.body || ''));
  const asset = (release.assets || []).find((item: {name?: string}) =>
    String(item.name || '').endsWith('.apk'),
  );
  return {
    tag: release.tag_name,
    versionCode: notes.versionCode,
    sha256: notes.sha256,
    assetUrl: asset?.url ?? null,
    assetName: asset?.name ?? null,
  };
};

export const readFile = async (token: string, path: string, ref: string) => {
  try {
    const file = await gh(
      token,
      'GET',
      `/repos/${REPO}/contents/${path}?ref=${encodeURIComponent(ref)}`,
    );
    if (file.encoding === 'base64' && file.content) {
      const clean = String(file.content).replace(/\s/g, '');
      const binary = globalThis.atob ? globalThis.atob(clean) : '';
      return binary;
    }
  } catch {
    return '';
  }
  return '';
};
