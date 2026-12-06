export const protocolVersion = 1;
export const healthReplyLimit = 1024;

export function isCircuitHealth(value) {
  return value?.ok === true && value.protocol === protocolVersion &&
    value.maxOffices === 100 && value.initialOffices === 11;
}
