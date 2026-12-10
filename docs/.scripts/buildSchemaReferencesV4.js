// Generates the schema reference pages under fern/pages/reference/schemas/ from
// the doc-detective-common JSON schemas. These pages are GENERATED — do not edit
// them by hand. To change a page, edit the schema's description/default/enum/etc.
// in src/common/src/schemas/src_schemas/ and re-run `npm run docs:build-schema-refs`.
//
// Ported from doc-detective.github.io/.scripts/buildSchemaReferencesV4.js and
// adapted for Fern: output path, /reference/schemas/ cross-links, and frontmatter
// (title + description) in place of a level-1 heading (Fern forbids H1 in content).

const fs = require("fs");
const path = require("path");
const parser = require("@apidevtools/json-schema-ref-parser");
const crypto = require("crypto");

// Load the schema set from THIS repo's doc-detective-common, not a published
// copy. The committed, dereferenced bundle is the source of truth and avoids a
// build step; fall back to the package export if it ever moves.
function loadSchemas() {
  const localBundle = path.resolve(
    __dirname,
    "../../src/common/src/schemas/schemas.json"
  );
  if (fs.existsSync(localBundle)) return require(localBundle);
  return require("doc-detective-common").schemas;
}
const schemas = loadSchemas();

// Map to store schemas by their ID to prevent duplicate generation
const schemaRegistry = new Map();

// Map to store schema titles to their file paths
const schemaPaths = new Map();

// Set to track schema files that have been generated
const generatedSchemaFiles = new Set();

// Output directory (Fern content path)
const outputDir = path.resolve(__dirname, "../fern/pages/reference/schemas");

// Content under fern/pages is MDX — see the "Documentation pages" rule in
// docs/AGENTS.md, which forbids the .md extension.
const pageExt = ".mdx";

// Base URL path that generated cross-links point at (Fern route, not Docusaurus).
// Hrefs are extensionless, so pageExt doesn't reach them.
const linkBase = "/reference/schemas";

// Map for tracking parent-child relationships
const parentChildRelationships = new Map();

// Function to create a valid file name from a path
function createValidFileName(str) {
  return str
    .replace(/[\(\)]/g, "")
    .replace(/[^\w.-]/g, "-")
    .toLowerCase();
}

// Function to generate a unique ID for a schema
function generateSchemaId(schema, path = "") {
  // If schema has a title, use it directly
  if (schema.title) {
    return schema.title;
  }

  // For schemas without title, use the path and a hash of content
  const content = JSON.stringify(schema);
  const contentHash = crypto
    .createHash("md5")
    .update(content)
    .digest("hex")
    .substring(0, 8);

  // Clean up the path to make it usable as a filename
  const cleanPath = path.replace(/\[\]/g, "-array").replace(/\./g, "-");

  return cleanPath + (cleanPath ? "-" : "") + contentHash;
}

// Resolve an object schema's effective properties, merging any `allOf` branches
// (e.g. a titled object composed as `allOf: [{ properties }, ...constraints]`).
// Returns null when the schema has no object properties.
function getEffectiveProperties(schema) {
  if (!schema || typeof schema !== "object") return null;
  let properties = schema.properties ? { ...schema.properties } : null;
  let required = Array.isArray(schema.required) ? [...schema.required] : [];
  // Field sets a `not: { required }` guard forbids together, such as
  // screenshot's `crop` and `fullPage`. A synthesized example sets none in full.
  let exclusive = Array.isArray(schema.not?.required) ? [schema.not.required] : [];
  if (Array.isArray(schema.allOf)) {
    for (const sub of schema.allOf) {
      const subEff = getEffectiveProperties(sub);
      if (subEff) {
        properties = { ...(properties || {}), ...subEff.properties };
        required = required.concat(subEff.required);
      }
      if (Array.isArray(sub?.not?.required)) exclusive.push(sub.not.required);
    }
  }
  // `dependencies: { a: { properties: { b: false } } }` forbids `a` with `b`.
  for (const [key, dep] of Object.entries(schema.dependencies || {})) {
    for (const [other, allowed] of Object.entries(dep?.properties || {})) {
      if (allowed === false) exclusive.push([key, other]);
    }
  }
  // A step that sets both fails when it runs (ADR 01255).
  exclusive.push(["elementImage", "frame"]);
  return properties ? { properties, required, exclusive } : null;
}

// A single-property wrapper whose property name matches its title, e.g. an action
// `{ dragAndDrop: { source, target } }` titled "dragAndDrop" — the step-level shape
// we want to document, in preference to the bare value schema of the same title.
function isSinglePropWrapper(schema, id) {
  const eff = getEffectiveProperties(schema);
  return !!(
    eff &&
    Object.keys(eff.properties).length === 1 &&
    Object.keys(eff.properties)[0] === id
  );
}

// Function to extract all object schemas from a schema
function extractObjectSchemas(schema, parentSchemaId = "", currentPath = "") {
  // Skip if null or not an object
  if (!schema || typeof schema !== "object") return {};

  const extractedSchemas = {};

  // If this is an object schema with properties (directly or composed via allOf)
  const effective = getEffectiveProperties(schema);
  if ((schema.type === "object" || !schema.type) && effective) {
    // Generate an ID for this schema
    const schemaId = generateSchemaId(schema, currentPath || parentSchemaId);

    // Store parent-child relationship
    if (parentSchemaId && schemaId !== parentSchemaId) {
      if (!parentChildRelationships.has(parentSchemaId)) {
        parentChildRelationships.set(parentSchemaId, new Set());
      }
      parentChildRelationships.get(parentSchemaId).add(schemaId);
    }

    // Register the schema for this id. On a title collision, prefer a single-
    // property wrapper (the step-level action shape) over a bare value schema,
    // so e.g. dragAndDrop documents `{ dragAndDrop: {...} }` like goTo does.
    const existing = schemaRegistry.get(schemaId);
    const preferNew =
      isSinglePropWrapper(schema, schemaId) &&
      !(existing && isSinglePropWrapper(existing, schemaId));
    if (!existing || preferNew) {
      schemaRegistry.set(schemaId, schema);
      extractedSchemas[schemaId] = schema;

      // Process properties (merged across allOf branches)
      for (const [propName, propSchema] of Object.entries(effective.properties)) {
        if (Object.keys(propSchema).length === 0) continue;
        const propPath = currentPath ? `${currentPath}.${propName}` : propName;
        const nestedSchemas = extractObjectSchemas(
          propSchema,
          schemaId,
          propPath
        );
        Object.assign(extractedSchemas, nestedSchemas);
      }
    }
  }

  // Handle array items
  if (schema.type === "array" && schema.items) {
    const itemSchemas = Array.isArray(schema.items)
      ? schema.items
      : [schema.items];
    for (let i = 0; i < itemSchemas.length; i++) {
      const itemPath = `${currentPath}[]`;
      const nestedSchemas = extractObjectSchemas(
        itemSchemas[i],
        parentSchemaId,
        itemPath
      );
      Object.assign(extractedSchemas, nestedSchemas);
    }
  }

  // Handle anyOf/oneOf/allOf. allOf object properties are also merged into the
  // page above via getEffectiveProperties; recursing here additionally surfaces
  // any titled object schemas nested inside allOf branches as their own pages.
  ["anyOf", "oneOf", "allOf"].forEach((key) => {
    if (Array.isArray(schema[key])) {
      schema[key].forEach((subSchema, index) => {
        const subPath = `${currentPath}${
          currentPath ? "." : ""
        }${key}[${index}]`;
        const nestedSchemas = extractObjectSchemas(
          subSchema,
          parentSchemaId,
          subPath
        );
        Object.assign(extractedSchemas, nestedSchemas);
      });
    }
  });

  return extractedSchemas;
}

// The pages whose defaults validation fills (ADR 01167). It mirrors
// applyDefaults in src/common/src/normalize/helpers.ts: each action's object
// branches and the plain nested objects under them, but nothing under another
// anyOf. Plus config's root, where Ajv fills them. Step-level keys and anything
// reached through a union, such as OpenAPI options, don't get the line.
const defaultedPages = new Set([schemas.config_v3.title]);
(function collectDefaultedPages() {
  const step = schemas.step_v3;
  const actions = Object.keys(step.properties).filter(
    (key) => !(key in step.components.schemas.common.properties)
  );
  const visit = (node) => {
    if (node.title) defaultedPages.add(node.title);
    const effective = getEffectiveProperties(node);
    for (const prop of Object.values(effective ? effective.properties : {})) {
      if (prop.type === "object" && !prop.required && !prop.anyOf) visit(prop);
    }
  };
  // The same branches applyDefaults reads: a root union's object branches, a
  // root object (dragAndDrop), or the `object` component (click's allOf root).
  for (const action of actions) {
    const schema = schemas[`${action}_v3`];
    const branches = schema.anyOf || (schema.properties ? [schema] : [schema.components?.schemas?.object]);
    for (const branch of branches) {
      if (branch?.properties || branch?.allOf) visit(branch);
    }
  }
})();

// Function to generate markdown for a schema
function generateSchemaMarkdown(schemaId, schema) {
  const title = schema.title || schemaId;
  const description =
    schema.description || `Reference for the \`${title}\` schema.`;

  // Fern frontmatter (title + description) replaces the Docusaurus-era H1.
  const heading = [
    "---",
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify(description)}`,
    "---",
    "",
    "{/* Generated by docs/.scripts/buildSchemaReferencesV4.js. Do not edit by hand;",
    "     update the schema in src/common and run `npm run docs:build-schema-refs`. */}",
    "",
  ];

  // Keep the human-readable description as the page intro when the schema has one.
  if (schema.description) {
    heading.push(escapeMdxBraces(schema.description), "");
  }

  // Add parent schemas section if this schema is referenced by others. Only link
  // to parents that are actually emitted as pages (titled schemas) — anonymous
  // hash-named parents are skipped at write time and would 404.
  const parentSchemas = [];
  for (const [parentId, children] of parentChildRelationships.entries()) {
    if (children.has(schemaId) && parentId !== schemaId) {
      const parentPath = schemaPaths.get(parentId);
      const parentSchema = schemaRegistry.get(parentId);
      if (parentPath && parentSchema && parentSchema.title) {
        parentSchemas.push(`- [${parentId}](${parentPath})`);
      }
    }
  }

  if (parentSchemas.length > 0) {
    heading.push("## Referenced In");
    heading.push("");
    heading.push(...parentSchemas);
    heading.push("");
  }

  // Fields
  const fields = ["## Fields", ""];

  // Process fields (merged across allOf branches)
  const effectiveFields = getEffectiveProperties(schema);
  // validate() fills these defaults, so results show them too (ADR 01167).
  if (
    defaultedPages.has(schemaId) &&
    Object.values(effectiveFields.properties).some((prop) => prop.default !== undefined)
  ) {
    fields.push("Validation applies the defaults shown here.", "");
  }
  fields.push("Field | Type | Description | Default", ":-- | :-- | :-- | :--");
  if (effectiveFields) {
    const parentForRequired = { required: effectiveFields.required };
    for (const [propName, propSchema] of Object.entries(
      effectiveFields.properties
    )) {
      // A `false` schema forbids the key, as includeSteps does for stepId.
      if (propSchema === false) continue;
      const row = generatePropertyRow(propName, propSchema, parentForRequired);
      fields.push(row);
    }
  }

  fields.push("");

  // Examples
  const examples = ["## Examples", ""];

  // A single-property wrapper schema (e.g. an action like `goTo`) carries its
  // real examples on the nested property — prefer those over synthesized ones.
  const eff = getEffectiveProperties(schema);
  const wrappedProp =
    eff && Object.keys(eff.properties).length === 1
      ? Object.entries(eff.properties)[0]
      : null;

  if (schema.examples && schema.examples.length > 0) {
    for (const example of schema.examples) {
      const snippet = ["```json", JSON.stringify(example, null, 2), "```", ""];
      examples.push(...snippet);
    }
  } else if (
    wrappedProp &&
    Array.isArray(wrappedProp[1].examples) &&
    wrappedProp[1].examples.length > 0
  ) {
    // Wrap each of the nested property's examples in the parent object.
    for (const example of wrappedProp[1].examples) {
      const snippet = [
        "```json",
        JSON.stringify({ [wrappedProp[0]]: example }, null, 2),
        "```",
        "",
      ];
      examples.push(...snippet);
    }
  } else {
    // Generate example based on schema
    const exampleObj = generateExampleFromSchema(schema);
    if (Object.keys(exampleObj).length > 0) {
      const snippet = [
        "```json",
        JSON.stringify(exampleObj, null, 2),
        "```",
        "",
      ];
      examples.push(...snippet);
    }
  }

  // Putting it all together
  // No example to show: leave out the heading rather than print an empty section.
  return heading.concat(fields).concat(examples.length > 2 ? examples : []).join("\n");
}

// Produce an example value for a single property schema. Returns undefined when
// no sensible value can be synthesized (so the caller omits the property).
function exampleValue(propSchema, depth = 0) {
  if (!propSchema || typeof propSchema !== "object" || depth > 5) return undefined;
  if (Array.isArray(propSchema.examples) && propSchema.examples.length > 0) return propSchema.examples[0];
  if (propSchema.default !== undefined) return propSchema.default;
  if (propSchema.const !== undefined) return propSchema.const;
  if (propSchema.enum) return propSchema.enum[0];

  switch (propSchema.type) {
    case "string":
      return "example";
    case "number":
    case "integer":
      return 42;
    case "boolean":
      return true;
    case "array": {
      // `[]` is invalid when the schema sets minItems, so fill the minimum with
      // a synthesized item, or omit the field when no item can be made.
      const min = propSchema.minItems || 0;
      if (min === 0) return [];
      const item = exampleValue(propSchema.items, depth + 1);
      return item === undefined ? undefined : Array(min).fill(item);
    }
  }

  // Object schemas (incl. allOf-composed). Build a minimal valid object: when the
  // object has required fields, include only those; small optional objects get a
  // full example; large optional objects are omitted (an empty `{}` would be
  // invalid when required fields exist, and noisy otherwise).
  const eff = getEffectiveProperties(propSchema);
  if (propSchema.type === "object" || eff) {
    if (!eff) return {};
    const required = eff.required || [];
    if (required.length > 0) {
      const obj = {};
      for (const key of required) {
        const v = exampleValue(eff.properties[key], depth + 1);
        if (v !== undefined) obj[key] = v;
      }
      return obj;
    }
    if (Object.keys(eff.properties).length <= 2) {
      return buildExampleObject(eff, depth + 1);
    }
    return undefined; // omit complex optional object
  }

  // anyOf/oneOf — use the first option.
  const options = propSchema.anyOf || propSchema.oneOf;
  if (Array.isArray(options) && options.length > 0) {
    return exampleValue(options[0], depth + 1);
  }

  return undefined;
}

// Build an example object from effective properties, skipping read-only/deprecated
// fields and omitting properties with no sensible synthesized value.
function buildExampleObject(eff, depth = 0) {
  const example = {};
  for (const [propName, propSchema] of Object.entries(eff.properties)) {
    // step_v3's root allow-list holds empty schemas. The real fields are in its branches.
    if (Object.keys(propSchema).length === 0) continue;
    if (propSchema.readOnly || propSchema.deprecated) continue;
    const completes = (eff.exclusive || []).some(
      (set) => set.includes(propName) && set.every((key) => key === propName || key in example)
    );
    if (completes) continue;
    const v = exampleValue(propSchema, depth);
    if (v === undefined) continue;
    // An optional `{}` teaches nothing, and as a check it matches anything. Required ones stay.
    const emptyObject = v !== null && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 0;
    if (emptyObject && !(eff.required || []).includes(propName)) continue;
    example[propName] = v;
  }
  return example;
}

// Function to generate an example from a schema
function generateExampleFromSchema(schema) {
  const eff = getEffectiveProperties(schema);
  if (!eff) return {};
  return buildExampleObject(eff);
}

// Function to generate a property row for the fields table
// Fern renders these pages as MDX, which parses `{...}` as a JS expression. A
// literal brace in schema prose (e.g. a description mentioning `{ "app": … }`)
// therefore breaks the build with "Could not parse expression with acorn".
// Escape braces to HTML entities, but leave backtick code spans untouched so
// inline code still renders verbatim.
function escapeMdxBraces(text) {
  return String(text)
    .split(/(`[^`]*`)/)
    .map((part) =>
      part.startsWith("`")
        ? part
        : part.replace(/\{/g, "&#123;").replace(/\}/g, "&#125;")
    )
    .join("");
}

function generatePropertyRow(propName, propSchema, parentSchema) {
  // Get type information
  let type = getTypeString(propSchema);

  // Get description with status prefix. Collapse literal newlines to <br/> so
  // multi-line schema descriptions don't break the markdown table row.
  let description = escapeMdxBraces(propSchema.description || "No description provided.")
    .replace(/\r?\n/g, "<br/>")
    .trim();

  // Add required/optional status (don't double-prefix when the description
  // already leads with the status word, e.g. a deprecated field's text).
  const startsWith = (word) =>
    new RegExp(`^${word}\\b`, "i").test(description);
  if (parentSchema.required && parentSchema.required.includes(propName)) {
    if (!startsWith("required")) description = "Required. " + description;
  } else if (propSchema.readOnly) {
    if (!startsWith("readonly")) description = "ReadOnly. " + description;
  } else if (propSchema.deprecated) {
    if (!startsWith("deprecated")) description = "Deprecated. " + description;
  } else {
    if (!startsWith("optional")) description = "Optional. " + description;
  }

  // Add enum values if present
  if (propSchema.enum) {
    let enums = `<br/><br/>Accepted values: \`${propSchema.enum.join(
      "`, `"
    )}\``;
    description = description + enums;
  }

  // Add constraint information
  const constraints = [];

  if (propSchema.minimum !== undefined) {
    constraints.push(`Minimum: ${propSchema.minimum}`);
  }
  if (propSchema.exclusiveMinimum !== undefined) {
    constraints.push(`Exclusive minimum: ${propSchema.exclusiveMinimum}`);
  }
  if (propSchema.maximum !== undefined) {
    constraints.push(`Maximum: ${propSchema.maximum}`);
  }
  if (propSchema.exclusiveMaximum !== undefined) {
    constraints.push(`Exclusive maximum: ${propSchema.exclusiveMaximum}`);
  }
  if (propSchema.minLength !== undefined) {
    constraints.push(`Minimum length: ${propSchema.minLength}`);
  }
  if (propSchema.maxLength !== undefined) {
    constraints.push(`Maximum length: ${propSchema.maxLength}`);
  }
  if (propSchema.pattern) {
    constraints.push(`Pattern: \`${propSchema.pattern}\``);
  }

  if (constraints.length > 0) {
    description += `<br/><br/>${constraints.join(". ")}`;
  }

  // Format default value. A property with no schema default still has to fill the
  // Default column — an empty final cell leaves a three-cell row under the
  // four-column header, which markdownlint flags as MD055/MD056.
  let defaultValue = "—";
  if (propSchema.default !== undefined) {
    if (propSchema.default !== null && typeof propSchema.default === "object") {
      // Objects and arrays are rendered as JSON in a double-backtick span so a
      // `{}` or `[]` body doesn't itself close the span. `null` is typeof
      // "object" but has no braces, so it takes the single-backtick path below.
      defaultValue = `\`\`${JSON.stringify(propSchema.default)}\`\``;
    } else if (propSchema.default === "") {
      // An empty-string default interpolates to a bare "``", which is malformed
      // markdown and tells the reader nothing. Show the quotes so it reads as
      // "defaults to the empty string".
      defaultValue = '`""`';
    } else {
      defaultValue = `\`${propSchema.default}\``;
    }
  }

  return `${propName} | ${type} | ${description} | ${defaultValue}`;
}

// A type array (`["number", "boolean"]`) is a union: "number or boolean", the
// action pages' convention. A bare `|` would split the markdown table cell.
function typeName(type) {
  return Array.isArray(type) ? type.join(" or ") : type;
}

// Function to get a string representation of a type
function getTypeString(schema) {
  if (!schema) return "unknown";

  // Constant value (e.g. `continue: { const: true }`)
  if (schema.const !== undefined) {
    return `\`${JSON.stringify(schema.const)}\``;
  }

  // A type-less `enum: [true, false]` is a boolean branch that Ajv can't coerce
  // (ADR 01161).
  if (!schema.type && schema.enum?.every((v) => typeof v === "boolean")) {
    return "boolean";
  }

  // Direct type
  if (schema.type) {
    let type = typeName(schema.type);

    // Handle objects with titles (reference to other schemas)
    if (schema.type === "object" && schema.title) {
      const schemaPath = schemaPaths.get(schema.title);
      // Only surface the title when it has its own page; otherwise plain `object`
      // so internal/validation-only titles don't leak as fake links.
      type = schemaPath ? `object([${schema.title}](${schemaPath}))` : "object";
    }

    // Handle arrays
    if (schema.type === "array" && schema.items) {
      const itemType = getArrayItemTypeString(schema.items);
      type = `array of ${itemType}`;
    }

    return type;
  }

  // Handle anyOf/oneOf
  if (schema.anyOf || schema.oneOf) {
    const options = schema.anyOf || schema.oneOf;

    if (options.length === 1) {
      return getTypeString(options[0]);
    }

    // Multiple options. Any option with a list of types lists each type on its
    // own line, on purpose for every schema, not only stopRecord's
    // `["boolean", "null"]`. It prints bare type names, so it suits primitive
    // types only. A list that mixes in "object" or "array" would lose that
    // branch's constraints here: give it its own option instead.
    return (
      "one of:<br/>" +
      options
        .flatMap((option) =>
          Array.isArray(option.type) ? option.type.map((type) => `- ${type}`) : [`- ${getTypeString(option)}`]
        )
        .join("<br/>")
    );
  }

  // A titled object schema (including one composed via allOf) links to its page.
  if (schema.title && getEffectiveProperties(schema)) {
    const schemaPath = schemaPaths.get(schema.title);
    return schemaPath ? `object([${schema.title}](${schemaPath}))` : "object";
  }

  // allOf without object semantics (e.g. a typed value plus constraint-only or
  // metadata-only branches): derive the type from the branch that actually
  // defines it, not from a title on a constraint branch.
  if (Array.isArray(schema.allOf)) {
    const typed = schema.allOf.find(
      (s) =>
        s &&
        (s.type || s.properties || s.enum || s.const || s.anyOf || s.oneOf)
    );
    if (typed) return getTypeString(typed);
  }

  // A bare object schema (properties only, no explicit type)
  if (getEffectiveProperties(schema)) return "object";

  return "unknown";
}

// Function to get a string representation of array item types
function getArrayItemTypeString(items) {
  if (!items) return "any";

  // Single item schema
  if (!Array.isArray(items)) {
    // If the item is an object with a title
    if (items.type === "object" && items.title) {
      const schemaPath = schemaPaths.get(items.title);
      return schemaPath
        ? `object([${items.title}](${schemaPath}))`
        : "object";
    }

    // Handle anyOf/oneOf
    if (items.anyOf || items.oneOf) {
      const options = items.anyOf || items.oneOf;
      if (options.length === 1) {
        return getTypeString(options[0]);
      }

      return (
        "one of: " + options.map((option) => getTypeString(option)).join(", ")
      );
    }

    return typeName(items.type) || "unknown";
  }

  // Multiple item schemas (tuple validation)
  return "tuple of various types";
}

// Main function
async function main() {
  const schemasToGenerate = [
    "checkLink_v3",
    "click_v3",
    "config_v3",
    "context_v3",
    "dragAndDrop_v3",
    "find_v3",
    "goTo_v3",
    "httpRequest_v3",
    "includeSteps_v3",
    "loadCookie_v3",
    "loadState_v3",
    "loadVariables_v3",
    "mockRequest_v3",
    "openApi_v3",
    "record_v3",
    "runBrowserScript_v3",
    "runCode_v3",
    "runShell_v3",
    "saveCookie_v3",
    "saveState_v3",
    "upload_v3",
    "screenshot_v3",
    "spec_v3",
    "step_v3",
    "stopRecord_v3",
    "swipe_v3",
    "test_v3",
    "type_v3",
    "wait_v3",
  ];

  // Process all schemas to extract object schemas
  for await (const key of schemasToGenerate) {
    let schema = schemas[key];
    if (!schema) {
      console.warn(`Schema not found, skipping: ${key}`);
      continue;
    }
    // Dereference schema
    schema = await parser.dereference(schema);

    // Extract all object schemas
    const extractedSchemas = extractObjectSchemas(schema);

    // Generate schema paths
    for (const [schemaId, _] of Object.entries(extractedSchemas)) {
      schemaPaths.set(schemaId, `${linkBase}/${createValidFileName(schemaId)}`);
    }
  }

  // Ensure output directory exists
  fs.mkdirSync(outputDir, { recursive: true });

  // Generate markdown files for each schema
  for (const [schemaId, schema] of schemaRegistry.entries()) {
    // Only emit pages for named schemas. Title-less, deeply-nested anonymous
    // sub-schemas (e.g. an inline `waitUntil` object) would otherwise produce
    // hash-named pages that pollute the auto-generated Schemas nav.
    if (!schema.title) continue;

    // Generate markdown content, normalize blank lines, ensure trailing newline
    let content = generateSchemaMarkdown(schemaId, schema);
    content = content.replace(/\n{3,}/g, "\n\n").replace(/\s+$/, "") + "\n";

    // Determine file name
    const fileName = `${createValidFileName(schemaId)}${pageExt}`;
    // Write file
    const filePath = path.join(outputDir, fileName);
    fs.writeFileSync(filePath, content);
    generatedSchemaFiles.add(fileName);

    console.log(`Generated schema file: ${fileName}`);
  }

  // Prune stale pages: this directory is owned entirely by the generator, so any
  // page no longer produced (schema removed or renamed) is dead and must go —
  // otherwise the drift check can't catch it (the file is unchanged, not new).
  // Both extensions are pruned, not just pageExt: these pages were `.md` before
  // the move to `.mdx`, so this clears the pre-rename files instead of orphaning
  // them beside their replacements.
  for (const existing of fs.readdirSync(outputDir)) {
    const isPage = existing.endsWith(".mdx") || existing.endsWith(".md");
    if (isPage && !generatedSchemaFiles.has(existing)) {
      fs.unlinkSync(path.join(outputDir, existing));
      console.log(`Removed stale schema file: ${existing}`);
    }
  }

  console.log(`Total schemas generated: ${generatedSchemaFiles.size}`);
}

module.exports = { exampleValue, generateExampleFromSchema };

// Run the main function when invoked as a script, not when required by a test.
if (require.main === module) {
  main().catch((err) => {
    console.error("Error generating schema references:", err);
    process.exit(1);
  });
}
