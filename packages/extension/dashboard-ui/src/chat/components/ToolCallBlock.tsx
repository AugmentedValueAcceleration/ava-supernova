/**
 * ToolCallBlock — top-level stream element for a tool call.
 *
 * Renders outside the assistant's chat bubble (distinct from text), with:
 *   - Header: status icon + verb + target (e.g. "Edit packages/core/agent.ts")
 *   - Optional summary chip (+15 −4 lines for diffs, output line count for bash)
 *   - Collapsible preview:
 *       - file_edit / file_write → DiffView (green/red lines)
 *       - bash → live partialOutput during run, final result when done
 *       - everything else → JSON args + text result
 */

import { useState, useCallback, useContext, useEffect } from 'react';
import { studioFailureText } from '@ava/core/creative';
import { StudioRoomContext } from '../studio-room';
import type { ToolCallDisplay } from '../../types/messages';
import { CopyButton } from './CopyButton';
import { getToolHeader } from './tool-header';
import { DiffView, getDiffStats } from './DiffView';
import { t, tt, useLocale, getLocale } from '../../i18n';
import { post } from '../../App';

interface ToolCallBlockProps {
  toolCall: ToolCallDisplay;
  onConfirmation: (confirmationId: string, approved: boolean, alwaysAllowCategory?: boolean) => void;
}

export function ToolCallBlock({ toolCall, onConfirmation }: ToolCallBlockProps) {
  useLocale();
  const { verb, target } = getToolHeader(toolCall.name, toolCall.arguments);
  const isFailed = toolCall.status === 'failed';
  const isPending = toolCall.status === 'pending_confirmation';
  const isRunning = toolCall.status === 'running';
  const inStudio = useContext(StudioRoomContext);

  const [expanded, setExpanded] = useState(isFailed || isPending);
  useEffect(() => {
    if (isFailed || isPending) setExpanded(true);
  }, [isFailed, isPending]);

  const getResult = useCallback(() => toolCall.result || '', [toolCall.result]);

  const diffStats = getDiffStats(toolCall.name, toolCall.arguments);

  const liveOutput = toolCall.partialOutput;
  const liveLineCount = liveOutput ? liveOutput.split('\n').length : 0;

  const resultLines = toolCall.result ? toolCall.result.split('\n').length : 0;

  // The Creative Studio is for everyone: a failed step says so in plain words,
  // and never prints the error. Ava still has all of it.
  if (inStudio && isFailed) {
    const said = studioFailureText(toolCall.result);
    return (
      <div className="my-1 flex items-start gap-2 pl-2.5 pr-2 py-1.5 text-[12px] leading-relaxed text-[var(--text-secondary)]"
        style={{ borderLeft: '2px solid color-mix(in srgb, var(--accent) 38%, transparent)' }}>
        <span aria-hidden className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
        <span>{tt(said.key, said.en)}</span>
      </div>
    );
  }

  return (
    <div className="my-1">
      {/* Inline tool row — a thin accent left-rule instead of a boxed card, so
          it reads as part of the conversation flow (one consistent log for
          coding + every other tool), not a widget dropped on top. */}
      <div
        className="overflow-hidden transition-colors"
        style={{
          borderLeft: `2px solid ${isFailed
            ? 'var(--vscode-inputValidation-errorBorder, #f85149)'
            : 'color-mix(in srgb, var(--accent) 38%, transparent)'}`,
        }}
      >
        <button
          aria-expanded={expanded}
          aria-label={`${verb}${target ? ' ' + target : ''} — ${toolCall.status}`}
          className="w-full flex items-center gap-2 pl-2.5 pr-2 py-1.5 text-left
                     hover:bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]
                     transition-colors border-none bg-transparent cursor-pointer
                     text-[var(--vscode-foreground)]"
          onClick={() => setExpanded(!expanded)}
        >
          <StatusIcon status={toolCall.status} />
          <span className="font-semibold text-[12px] flex-shrink-0">{verb}</span>
          {target && (
            <span className="text-[12px] opacity-70 font-mono truncate">
              {target}
            </span>
          )}
          <div className="ml-auto flex items-center gap-2 flex-shrink-0">
            {diffStats && (diffStats.added > 0 || diffStats.removed > 0) && (
              <DiffChip added={diffStats.added} removed={diffStats.removed} />
            )}
            {!diffStats && resultLines > 0 && !isRunning && !isPending && (
              <span className="text-[10px] opacity-50">
                {resultLines} line{resultLines === 1 ? '' : 's'}
              </span>
            )}
            {isRunning && liveLineCount > 0 && (
              <span className="text-[10px] opacity-60">
                {liveLineCount} line{liveLineCount === 1 ? '' : 's'}…
              </span>
            )}
            <span className="text-[9px] opacity-40">
              {expanded ? '▲' : '▼'}
            </span>
          </div>
        </button>

        {isPending && toolCall.confirmationId && (
          <div className="pl-2.5 pr-2 py-2 space-y-2">
            <p className="whitespace-pre-line m-0 text-[12.5px] leading-relaxed text-[var(--text-primary)]">
              {toolCall.summary || t('tool.allow_prompt', { tool: toolCall.name })}
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] transition hover:bg-[var(--accent)]/20 cursor-pointer"
                onClick={() => onConfirmation(toolCall.confirmationId!, true)}
              >
                {t('tool.allow')}
              </button>
              {toolCall.name !== 'design_install_font' && (
                <button
                  className="rounded-lg border border-[var(--border)] bg-transparent px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] cursor-pointer"
                  onClick={() => onConfirmation(toolCall.confirmationId!, true, true)}
                  title={t('tool.always_allow_category_tip')}
                >
                  {t('tool.always_allow')}
                </button>
              )}
              <button
                className="ml-auto rounded-lg border border-[var(--border)] bg-transparent px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] cursor-pointer"
                onClick={() => onConfirmation(toolCall.confirmationId!, false)}
              >
                {t('tool.deny')}
              </button>
            </div>
          </div>
        )}

        {expanded && !isPending && (
          <div className="pl-2.5 pr-1 pb-1.5">
            {diffStats ? (
              <DiffView
                toolName={toolCall.name}
                argsJson={toolCall.arguments}
                expanded={expanded}
              />
            ) : (
              <div
                className="rounded-md px-2.5 py-2 space-y-2"
                style={{ background: 'color-mix(in srgb, var(--accent) 6%, transparent)' }}
              >
                {toolCall.arguments && toolCall.arguments !== '{}' && (
                  <details className="group">
                    <summary className="opacity-40 cursor-pointer hover:opacity-60 text-[10px]">
                      {t('tool.arguments')}
                    </summary>
                    <pre className="mt-1 text-[11px] overflow-x-auto whitespace-pre-wrap opacity-75 max-h-40 overflow-y-auto font-mono">
                      {formatArgs(toolCall.arguments)}
                    </pre>
                  </details>
                )}

                {isRunning && liveOutput && (
                  <pre className="text-[11px] overflow-x-auto whitespace-pre-wrap opacity-80 max-h-40 overflow-y-auto font-mono">
                    {liveOutput}
                  </pre>
                )}

                {toolCall.result && (
                  <div className="relative group/output">
                    <pre
                      className={`text-[11px] overflow-x-auto whitespace-pre-wrap max-h-60 overflow-y-auto font-mono
                                  ${isFailed ? 'text-[var(--vscode-errorForeground)]' : 'opacity-85'}`}
                    >
                      {toolCall.result.slice(0, 4000)}
                      {toolCall.result.length > 4000 && `\n${t('tool.truncated')}`}
                    </pre>
                    <CopyButton
                      getText={getResult}
                      className="absolute top-1 right-1 w-5 h-5
                                 opacity-0 group-hover/output:opacity-60 hover:!opacity-100"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {!isRunning && !isPending && !isFailed && (
        <ViewFiles files={viewableFiles(toolCall.name, toolCall.result)} onView={(path) => post({ type: 'view_document', path, locale: getLocale() })} />
      )}
    </div>
  );
}

/** Files a document tool made that the viewer can show (Documents 1.0 Part 4):
 *  "Built → C:\\…\\documents\\overview.pdf", "Created spreadsheet: …/budget.xlsx". */
function viewableFiles(name: string, result: string | undefined): string[] {
  if (!result || (name !== 'document_author' && name !== 'document_manage')) return [];
  const found = result.match(/(?:[A-Za-z]:[\\/]|\/)[^\n"'`|]*?\.(?:pdf|docx|xlsx|ods|csv)\b/gi) ?? [];
  return [...new Set(found.map((p) => p.trim()))];
}

function ViewFiles({ files, onView }: { files: string[]; onView: (path: string) => void }) {
  if (!files.length) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-3">
      {files.map((f) => (
        <button key={f} type="button" onClick={() => onView(f)}
          className="flex items-center gap-1.5 rounded-md border-none bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:opacity-90 cursor-pointer">
          {tt('library.view', 'View')} · {f.split(/[\\/]/).pop()}
        </button>
      ))}
    </div>
  );
}

function DiffChip({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="text-[10px] font-mono flex items-center gap-1">
      {added > 0 && (
        <span style={{ color: 'var(--vscode-gitDecoration-addedResourceForeground, #2ea043)' }}>
          +{added}
        </span>
      )}
      {removed > 0 && (
        <span style={{ color: 'var(--vscode-gitDecoration-deletedResourceForeground, #f85149)' }}>
          −{removed}
        </span>
      )}
    </span>
  );
}

function StatusIcon({ status }: { status: ToolCallDisplay['status'] }) {
  if (status === 'running') {
    return (
      <span
        className="inline-block w-3 h-3 border-[1.5px] border-t-transparent rounded-full animate-spin flex-shrink-0"
        style={{ borderColor: 'var(--vscode-textLink-foreground, #3794ff)', borderTopColor: 'transparent' }}
      />
    );
  }
  if (status === 'success') {
    return (
      <span
        className="text-[11px] flex-shrink-0 leading-none"
        style={{ color: 'var(--vscode-testing-iconPassed, #4caf50)' }}
      >
        ✓
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span
        className="text-[11px] flex-shrink-0 leading-none"
        style={{ color: 'var(--vscode-testing-iconFailed, #f44336)' }}
      >
        ✗
      </span>
    );
  }
  return (
    <span className="text-[11px] flex-shrink-0 leading-none opacity-40">
      ○
    </span>
  );
}

function formatArgs(argsJson: string): string {
  try {
    return JSON.stringify(JSON.parse(argsJson), null, 2);
  } catch {
    return argsJson;
  }
}
