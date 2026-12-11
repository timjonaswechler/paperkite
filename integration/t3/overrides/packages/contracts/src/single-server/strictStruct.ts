import * as Schema from "effect/Schema";
import * as SchemaAST from "effect/SchemaAST";

// parseOptions annotations do not enforce excess-property rejection in the pinned
// Effect parser. A never-valued excess-key signature survives JSON codec derivation.
export const strictStruct = <Fields extends Schema.Struct.Fields>(
  schema: Schema.Struct<Fields>,
) => {
  const ast = schema.ast;
  const unknownKey = Schema.String.check(
    Schema.makeFilter((key) => !Object.hasOwn(schema.fields, key)),
  );
  return schema.rebuild(
    new SchemaAST.Objects(
      ast.propertySignatures,
      [...ast.indexSignatures, new SchemaAST.IndexSignature(unknownKey.ast, Schema.Never.ast)],
      ast.annotations,
      ast.checks,
      ast.encoding,
      ast.context,
      ast.encodingChecks,
    ),
  );
};
