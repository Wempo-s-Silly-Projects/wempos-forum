// Copyright 2026 ItsWempo
//
// This file is part of Wempo's Forum.
//
// Wempo's Forum is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful, but
// WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the
// GNU Affero General Public License along with this program.  If not,
// see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

// Types for the slice of css-tree 3 that api/profile-css.ts uses. css-tree
// ships no types of its own, and @types/css-tree describes the v2 root entry,
// not the v3 subpath imports (css-tree/parser, /generator, /walker).
//
// The node union is CLOSED on purpose: every node type css-tree 3 can emit is
// named (lib/syntax/node/), so `node.type === "Function"` narrows to a node
// that really has `name`, and a misspelt type string is a compile error. The
// sanitizer relies on those type checks, so they must not quietly widen.

declare namespace CssTree {
  interface List<T> {
    toArray(): T[];
  }

  interface Parent {
    readonly children: List<Node>;
  }

  interface ValueNode extends Parent { readonly type: "Value" }
  interface FunctionNode extends Parent { readonly type: "Function"; readonly name: string }
  interface UrlNode { readonly type: "Url"; readonly value: string }
  interface RawNode { readonly type: "Raw"; readonly value: string }
  interface IdentifierNode { readonly type: "Identifier"; readonly name: string }
  interface CombinatorNode { readonly type: "Combinator"; readonly name: string }
  interface NestingSelectorNode { readonly type: "NestingSelector" }
  interface SelectorNode extends Parent { readonly type: "Selector" }
  interface SelectorListNode extends Parent { readonly type: "SelectorList" }
  interface BlockNode extends Parent { readonly type: "Block" }
  interface StyleSheetNode extends Parent { readonly type: "StyleSheet" }
  interface AtrulePreludeNode extends Parent { readonly type: "AtrulePrelude" }
  interface DeclarationNode {
    readonly type: "Declaration";
    readonly property: string;
    readonly value: Node;
    readonly important: boolean | string;
  }
  interface RuleNode { readonly type: "Rule"; readonly prelude: Node; readonly block: BlockNode }
  interface AtruleNode {
    readonly type: "Atrule";
    readonly name: string;
    readonly prelude: Node | null;
    readonly block: BlockNode | null;
  }
  // Every other css-tree 3 node type. Some carry children; none of their
  // other fields are read by the forum.
  interface OtherNode {
    readonly type:
      | "AnPlusB" | "AttributeSelector" | "Brackets" | "CDC" | "CDO" | "ClassSelector" | "Comment"
      | "Condition" | "DeclarationList" | "Dimension" | "Feature" | "FeatureFunction" | "FeatureRange"
      | "GeneralEnclosed" | "Hash" | "IdSelector" | "Layer" | "LayerList" | "MediaQuery"
      | "MediaQueryList" | "Nth" | "Number" | "Operator" | "Parentheses" | "Percentage"
      | "PseudoClassSelector" | "PseudoElementSelector" | "Ratio" | "Scope" | "String"
      | "SupportsDeclaration" | "TypeSelector" | "UnicodeRange" | "WhiteSpace";
    readonly children?: List<Node> | null;
  }

  type Node =
    | ValueNode | FunctionNode | UrlNode | RawNode | IdentifierNode | CombinatorNode
    | NestingSelectorNode | SelectorNode | SelectorListNode | BlockNode | StyleSheetNode
    | AtrulePreludeNode | DeclarationNode | RuleNode | AtruleNode | OtherNode;

  interface ParseOptions {
    readonly parseValue?: boolean;
    readonly parseCustomProperty?: boolean;
    readonly parseAtrulePrelude?: boolean;
    readonly onParseError?: (error: unknown) => void;
  }
}

declare module "css-tree/parser" {
  const parse: (text: string, options?: CssTree.ParseOptions) => CssTree.Node;
  export default parse;
}

declare module "css-tree/generator" {
  const generate: (node: CssTree.Node) => string;
  export default generate;
}

declare module "css-tree/walker" {
  // `this` inside a walker callback: the enclosing at-rule and rule, if any.
  interface WalkContext { readonly atrule: CssTree.AtruleNode | null; readonly rule: CssTree.RuleNode | null }
  interface WalkOptions {
    readonly visit?: CssTree.Node["type"];
    readonly enter?: (this: WalkContext, node: CssTree.Node) => void;
    readonly leave?: (this: WalkContext, node: CssTree.Node) => void;
  }
  const walk: {
    (node: CssTree.Node, visit: (this: WalkContext, node: CssTree.Node) => void): void;
    (node: CssTree.Node, options: WalkOptions): void;
  };
  export default walk;
}
