import vm from 'node:vm';

export interface EjsEvalContext {
  statData: Record<string, any>;
  charName: string;
  userName: string;
}

function getByPath(obj: any, pathStr: string, defaultVal?: any): any {
  if (!obj || typeof obj !== 'object' || !pathStr) return defaultVal;
  const clean = pathStr.replace(/^stat_data\./, '');
  const parts = clean.split('.').filter(Boolean);
  let cur: any = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return defaultVal;
    cur = cur[part];
  }
  return cur === undefined ? defaultVal : cur;
}

function setByPath(obj: any, pathStr: string, value: any): void {
  if (!obj || typeof obj !== 'object' || !pathStr) return;
  const clean = pathStr.replace(/^stat_data\./, '');
  const parts = clean.split('.').filter(Boolean);
  if (parts.length === 0) return;
  let cur: any = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
    cur = cur[k];
  }
  cur[parts[parts.length - 1]] = value;
}

/**
 * Compiles a standard ST-Prompt-Template (EJS) string (`<% ... %>`, `<%= ... %>`, `<%- ... %>`, `<%_ ... _%>`, `<%# ... %>`)
 * into a JS function body that builds `__out`.
 */
function compileEjsToJs(template: string): string {
  const tokenRe = /<%([_=#-]?)\s*([\s\S]*?)\s*([_-]?)%>/g;
  let code = 'let __out = "";\n';
  let lastIdx = 0;
  let m: RegExpExecArray | null;

  while ((m = tokenRe.exec(template)) !== null) {
    let literal = template.slice(lastIdx, m.index);
    const openFlag = m[1];
    const body = m[2];
    const closeFlag = m[3];

    if (openFlag === '_') {
      literal = literal.replace(/[ \t]+$/, '');
    }
    if (literal) {
      code += `__out += ${JSON.stringify(literal)};\n`;
    }

    if (openFlag === '#') {
      // Comment tag: emit nothing
    } else if (openFlag === '=' || openFlag === '-') {
      code += `{\n  const __v = (${body});\n  if (__v !== undefined && __v !== null) __out += String(__v);\n}\n`;
    } else {
      code += `${body}\n`;
    }

    lastIdx = tokenRe.lastIndex;
    if (closeFlag === '_' || closeFlag === '-') {
      // Trim trailing newline after closing _%> or -%>
      if (template.slice(lastIdx, lastIdx + 2) === '\r\n') lastIdx += 2;
      else if (template[lastIdx] === '\n') lastIdx += 1;
    }
  }

  if (lastIdx < template.length) {
    code += `__out += ${JSON.stringify(template.slice(lastIdx))};\n`;
  }
  code += 'return __out;';
  return code;
}

/**
 * Safely evaluates SillyTavern ST-Prompt-Template (EJS) expressions inside Lorebooks and Character prompts
 * using a fast-path check and a 50ms sandboxed `node:vm` context.
 * Falls back gracefully to the original text if a card contains malformed or unsupported EJS.
 */
export function evaluateEjsTemplate(text: string, ctx: EjsEvalContext): string {
  if (!text || !text.includes('<%')) return text;

  try {
    const statClone = JSON.parse(JSON.stringify(ctx.statData || {}));
    const vars = { stat_data: statClone };

    const getvar = (pathStr: string, defaultVal?: any) => {
      if (typeof pathStr !== 'string') return defaultVal;
      if (pathStr === 'stat_data') return statClone;
      if (pathStr.startsWith('stat_data.')) return getByPath(statClone, pathStr, defaultVal);
      const fromStat = getByPath(statClone, pathStr, undefined);
      if (fromStat !== undefined) return fromStat;
      return getByPath(vars, pathStr, defaultVal);
    };

    const setvar = (pathStr: string, val: any) => {
      if (typeof pathStr !== 'string') return;
      setByPath(statClone, pathStr, val);
    };

    const lightLodash = {
      get: (obj: any, pathStr: string, def?: any) => getByPath(obj, pathStr, def),
      has: (obj: any, pathStr: string) => getByPath(obj, pathStr, undefined) !== undefined,
      isEmpty: (val: any) => {
        if (val == null) return true;
        if (Array.isArray(val) || typeof val === 'string') return val.length === 0;
        if (typeof val === 'object') return Object.keys(val).length === 0;
        return false;
      },
    };

    const jsBody = compileEjsToJs(text);
    const sandbox = vm.createContext({
      stat_data: statClone,
      variables: vars,
      getvar,
      setvar,
      get_var: getvar,
      set_var: setvar,
      user: ctx.userName,
      char: ctx.charName,
      _: lightLodash,
      Math,
      JSON,
      Number,
      String,
      Boolean,
      Array,
      Object,
      parseInt,
      parseFloat,
      isNaN,
    });

    const script = new vm.Script(`(function() {\n${jsBody}\n})()`);
    const result = script.runInContext(sandbox, { timeout: 50 });
    return typeof result === 'string' ? result : text;
  } catch {
    return text;
  }
}
