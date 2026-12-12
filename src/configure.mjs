import { loadState, updateState, loadSecrets, saveSecrets } from './state.mjs';
import { startGateway, stopGateway, gatewayStartedByUs, connect } from './omniroute.mjs';
import { suggestModels, PROVIDERS } from './providers.mjs';

/**
 * Push the user's choices into the private gateway:
 *   providers (keys) → client key → a "megalomanic" combo that Claude Code uses as its model.
 * Provider keys are passed straight through and never stored or logged by Megalomanic.
 */
export async function configureGateway({ providers, localModel, log }) {
  const { port } = await startGateway(log);
  const { gw, secrets } = await connect(port);

  const added = [];
  const failed = [];
  const warnings = [];
  for (const p of providers) {
    const label = PROVIDERS.find((x) => x.id === p.id)?.name || p.id;
    log(`Connecting ${label} and checking the key…`);
    try {
      const r = await gw.addProvider({ provider: p.id, apiKey: p.apiKey, name: `megalomanic-${p.id}` });
      added.push(p.id);
      if (r.warning) {
        warnings.push(`${label}: ${r.warning}`);
        log(`  ⚠ ${r.warning}`);
      } else log('  ✓ key accepted');
    } catch (e) {
      failed.push({ id: p.id, label, error: e.message });
      log(`  ✗ ${label}: ${e.message}`);
    }
  }
  let localOk = false;
  if (localModel) {
    log('Connecting your local Ollama model…');
    try {
      await gw.addLocalOllama();
      localOk = true;
    } catch (e) {
      log(`  ✗ Local model: ${e.message}`);
    }
  }

  let clientKey = secrets.clientKey;
  if (!clientKey) {
    log('Creating a private access key for Claude Code…');
    clientKey = await gw.createClientKey('megalomanic-claude-code');
    saveSecrets({ ...secrets, clientKey });
  }

  log('Looking up the models your keys unlock…');
  const all = await gw.listRoutableModels(clientKey);
  const st = loadState();
  const allProviders = [...new Set([...(st.providers || []), ...added])];
  const cloud = suggestModels(all, allProviders);
  // The gateway lists only embedding models for Ollama, so build the chat model id ourselves.
  const local = localOk ? [`ollama-local/${localModel}`] : [];
  const chain = [...cloud, ...local];
  if (!chain.length) {
    throw new Error(failed.length ? failed.map((f) => `${f.label}: ${f.error}`).join(' ') : 'None of the connected providers returned any usable models. Double-check the keys and try again.');
  }
  log(`Model order: ${chain.join('  →  ')}`);
  await gw.upsertCombo({ name: st.comboName, models: chain });

  if (failed.length) {
    throw new Error(`Saved what worked, but ${failed.map((f) => `${f.label}: ${f.error}`).join(' ')} Fix the key and press Save again.`);
  }
  updateState({ providers: allProviders, steps: { ...loadState().steps, configured: true } });
  return { models: chain, warnings };
}

export async function testGateway(log) {
  const st = loadState();
  const secrets = loadSecrets();
  if (!secrets?.clientKey) throw new Error('Setup is not finished yet.');
  const { port } = await startGateway(log);
  const { gw } = await connect(port);
  log('Sending a test message…');
  const reply = await gw.testMessage(secrets.clientKey, st.comboName);
  return { reply, model: st.comboName };
}

export function closeGatewayIfOurs() {
  if (gatewayStartedByUs()) stopGateway();
}
