import path from 'node:path'
import type { TSESLint, TSESTree } from '@typescript-eslint/utils'
import {
  isComponent,
  isLayer,
  matchesAllowedModule,
  visitModuleSources,
} from '../module-sources.js'
import type { CreateOnceRule } from '../create-once-rule.js'

function isTypeOnlyReference(node: TSESTree.Node): boolean {
  let parent = node.parent
  while (parent?.type === 'TSLiteralType') parent = parent.parent
  if (!parent) return false

  if (parent.type === 'ImportDeclaration') {
    return (
      parent.importKind === 'type' ||
      (parent.specifiers.length > 0 &&
        parent.specifiers.every(
          (specifier) =>
            specifier.type === 'ImportSpecifier' &&
            specifier.importKind === 'type',
        ))
    )
  }
  if (parent.type === 'ExportNamedDeclaration') {
    return (
      parent.exportKind === 'type' ||
      (parent.specifiers.length > 0 &&
        parent.specifiers.every((specifier) => specifier.exportKind === 'type'))
    )
  }
  if (parent.type === 'ExportAllDeclaration') {
    return parent.exportKind === 'type'
  }
  if (parent.type === 'TSImportType') return true
  if (parent.type === 'TSExternalModuleReference') {
    const declaration = parent.parent
    return (
      declaration.type === 'TSImportEqualsDeclaration' &&
      declaration.importKind === 'type'
    )
  }
  return false
}

function isReactRuntime(source: string): boolean {
  return (
    source === 'react' ||
    source.startsWith('react/') ||
    source === 'react-dom' ||
    source.startsWith('react-dom/') ||
    /^@tanstack\/react-[^/]+(?:\/|$)/u.test(source)
  )
}

interface AllowEntry {
  /** Module path matched against the end of each import path. */
  from: string
}

export interface UtilityImportsOptions {
  allow?: AllowEntry[]
}

const utilityImports: CreateOnceRule<
  TSESLint.RuleModule<'forbiddenImport', [UtilityImportsOptions?]>
> = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Keep pure utilities independent of application, presentation, and React runtime layers.',
    },
    schema: [
      {
        type: 'object',
        properties: {
          allow: {
            type: 'array',
            items: {
              type: 'object',
              properties: { from: { type: 'string', minLength: 1 } },
              required: ['from'],
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      forbiddenImport:
        'Utilities must not import "{{source}}". Keep application and presentation dependencies in their owning layers; type-only React contracts are allowed. List a module that only shares a layer\'s name in this rule\'s "allow" option.',
    },
  },
  createOnce(context) {
    let allow: AllowEntry[]
    let directory: string

    return {
      before() {
        allow = context.options[0]?.allow ?? []
        directory = path.posix.dirname(context.filename.replace(/\\/g, '/'))
      },
      ...visitModuleSources(context, (source, _names, node) => {
        const forbidden =
          ['components', 'hooks', 'services', 'views'].some((layer) =>
            isLayer(source, layer),
          ) ||
          (['view', 'ui'] as const).some((kind) => isComponent(source, kind)) ||
          /\.logic(?:\.[cm]?[jt]sx?)?$/iu.test(source) ||
          (isReactRuntime(source) && !isTypeOnlyReference(node))
        if (!forbidden) return false
        return !allow.some((entry) =>
          matchesAllowedModule(directory, source, entry.from),
        )
      }),
    }
  },
}

export default utilityImports
