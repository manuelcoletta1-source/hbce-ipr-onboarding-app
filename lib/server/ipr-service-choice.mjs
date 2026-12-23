// Candidate routing only. Consume fresh server verifier results, never request fields.
// A route is not a session, an execution grant, or an activation instruction.
export function planService(service, checks) {
  const stop = (reason) => ({ route: null, reason });
  if (service !== 'decision-proof' && service !== 'joker-c2') return stop('UNKNOWN_SERVICE');
  const required = ['session','holderBinding','c07Signature','c07Validity','c07NotRevoked',
    'c07CycleAndEvidence','workspaceMembership','serviceEntitlement'];
  if (service === 'joker-c2') required.push('explicitAiChoice','runtimePermission');
  for (const key of required) {
    if (!checks || !Object.hasOwn(checks,key) || checks[key] !== 'PASS') return stop(key);
  }
  return { route: service, reason: 'ELIGIBLE_FOR_SERVICE_REVIEW' };
}
