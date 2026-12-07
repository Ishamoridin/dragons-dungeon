import { useState } from 'react'
import { CalendarPlus } from 'lucide-react'
import type { EssenceCharacterData, EssenceHolding, EssenceTechnique } from './EssenceTypes'
import { refinementPlan, type EssenceChange } from './EssenceChanges'
import { combinesInto, rateLabel, recipeFor, textOn, treeNode, TREE_NODES, type TreeNode } from './EssenceTreeData'
import { essenceHoldingMarkers, essenceHoldingName } from './EssenceSystem'

const NODES = TREE_NODES
const FONT_WEEK_MINUTES = 10080

const NODE_W = 172
const NODE_H = 38
const GAP_X = 56
const ROW_H = 24
const FIRST_ROW = 31
const LAST_ROW = 62

const left = (node: TreeNode) => (node.tier - 1) * (NODE_W + GAP_X)
const top = (node: TreeNode) => (node.row - FIRST_ROW) * ROW_H

const WIDTH = 5 * NODE_W + 4 * GAP_X
const HEIGHT = (LAST_ROW - FIRST_ROW) * ROW_H + NODE_H

const byName = new Map(NODES.map((node) => [node.name, node]))

// Lines run from each ingredient to what it combines into; same-tier links (Light to Violation, Harmony to Breach) run vertically.
function edgePath(parent: TreeNode, child: TreeNode): string {
  if (parent.tier === child.tier) {
    const x = left(parent) + NODE_W / 2
    const goingDown = child.row > parent.row
    const y1 = goingDown ? top(parent) + NODE_H : top(parent)
    const y2 = goingDown ? top(child) : top(child) + NODE_H
    return `M ${x} ${y1} L ${x} ${y2}`
  }
  const x1 = left(parent) + NODE_W
  const y1 = top(parent) + NODE_H / 2
  const x2 = left(child)
  const y2 = top(child) + NODE_H / 2
  const bend = (x2 - x1) / 2
  return `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`
}

type TemperingNote = { title: string; text: string }

// Tempering descriptions come from the character's own "Tempered by ..." techniques.
function temperingNotes(name: string, techniques: EssenceTechnique[]): TemperingNote[] {
  const word = new RegExp(`\\b${name}\\b`, 'i')
  return techniques
    .filter((technique) => /temper/i.test(technique.Name) && word.test(technique.Name))
    .map((technique) => ({ title: technique.Name, text: technique.Details }))
}

function QuantityDialog({
  title,
  label = 'Quantity',
  hint,
  max,
  askNote,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  title: string
  label?: string
  hint?: (amount: number) => string
  max?: number
  askNote: boolean
  confirmLabel: string
  onCancel: () => void
  onConfirm: (amount: number, note: string) => void
}) {
  const [amount, setAmount] = useState(1)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  return (
    <div className="dm-modal-backdrop dm-modal-backdrop-secondary" onClick={onCancel}>
      <form
        className="dm-character-modal change-dialog"
        noValidate
        role="dialog"
        aria-modal="true"
        aria-labelledby="essence-quantity-title"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault()
          if (!Number.isInteger(amount) || amount < 1) {
            setError('Enter a whole number above zero.')
          } else if (max !== undefined && amount > max) {
            setError(`Only ${max} is available.`)
          } else {
            onConfirm(amount, note)
          }
        }}
      >
        <h2 id="essence-quantity-title">{title}</h2>
        <label className="dm-field-label">{label}
          <input
            type="number"
            min={1}
            max={max}
            step={1}
            value={amount}
            autoFocus
            onChange={(event) => {
              const value = event.currentTarget.valueAsNumber
              setAmount(Number.isNaN(value) ? 0 : value)
              setError('')
            }}
          />
        </label>
        {hint && amount > 0 && <p className="essence-note">{hint(amount)}</p>}
        {askNote && (
          <label className="dm-field-label">Note (optional)
            <textarea
              rows={2}
              value={note}
              onChange={(event) => {
                const value = event.currentTarget.value
                setNote(value)
              }}
            />
          </label>
        )}
        {error && <p className="schedule-error" role="alert">{error}</p>}
        <div className="change-dialog-actions">
          <button type="button" onClick={onCancel}>Cancel</button>
          <button type="submit" className="dm-primary-action">{confirmLabel}</button>
        </div>
      </form>
    </div>
  )
}

function EssenceDialog({
  node,
  data,
  techniques,
  playerView,
  onSelect,
  onChange,
  onClose,
}: {
  node: TreeNode
  data: EssenceCharacterData
  techniques: EssenceTechnique[]
  playerView: boolean
  onSelect: (name: string) => void
  onChange?: (change: EssenceChange) => void
  onClose: () => void
}) {
  const [quantity, setQuantity] = useState<'add' | 'remove' | 'refine' | null>(null)
  const holding = data.Essences.find((item) => essenceHoldingName(item.Name) === node.name)
  const amount = holding?.Amount ?? 0
  const hasHolding = (name: string) => data.Essences.some((holding) => essenceHoldingName(holding.Name) === name)
  const into = combinesInto(node.name).filter((target) => hasHolding(target.name))
  const notes = temperingNotes(node.name, techniques)
  const recipe = recipeFor(node, data.EssenceRecipes, techniques)
  const plan = refinementPlan(data, node.name)
  const overridden = Boolean(data.EssenceRecipes?.[node.name])
  const [cost, setCost] = useState(recipe.Cost)
  const [yieldAmount, setYieldAmount] = useState(recipe.Yield)

  const link = (name: string) => (
    <button type="button" className="essence-link" key={name} style={{ background: treeNode(name)?.color, color: textOn(treeNode(name)?.color ?? '#000000') }} onClick={() => onSelect(name)}>
      {name}
    </button>
  )

  return (
    <div className="dm-modal-backdrop" onClick={onClose}>
      <section className="dm-character-modal essence-dialog" role="dialog" aria-modal="true" aria-labelledby="essence-dialog-title" onClick={(event) => event.stopPropagation()}>
        <header className="dm-modal-header">
          <div className="essence-dialog-title">
            <span className="essence-swatch" style={{ background: node.color }} aria-hidden="true" />
            <div>
              <p className="eyebrow">Tier {node.tier}{holding?.Tempered ? ' \u00b7 Tempered' : ''}</p>
              <h2 id="essence-dialog-title">{node.name}</h2>
            </div>
          </div>
          <button type="button" className="modal-toggle" onClick={onClose}>Close</button>
        </header>

        <div className="essence-amount">
          <span>Available</span>
          <strong>{amount.toLocaleString()}</strong>
          {onChange && (
            <span className="essence-amount-actions">
              <button type="button" onClick={() => setQuantity('add')}>Add</button>
              <button type="button" onClick={() => setQuantity('remove')} disabled={amount === 0}>Remove</button>
            </span>
          )}
        </div>

        <div className="essence-dialog-block">
          <h3>Combines from</h3>
          {node.from.length === 0 || !plan ? <p className="essence-note">A base essence; it is harvested, cultivated or looted rather than combined.</p> : (
            <>
              <div className="essence-link-row">{node.from.filter(hasHolding).map(link)}</div>
              <p className="essence-note">Refinement rate {rateLabel(node, recipe)}{overridden ? ' (set by the DM)' : ''}</p>
              <p className="essence-note">
                {plan.inputs.map((input) => `${input.held.toLocaleString()} ${input.name}`).join(' \u00b7 ')} on hand
                {plan.maxBatches > 0 ? ` \u00b7 enough for ${plan.maxBatches.toLocaleString()} batch${plan.maxBatches === 1 ? '' : 'es'}` : ' \u00b7 not enough to refine'}
              </p>
              {onChange && (
                <div className="essence-amount-actions essence-refine-actions">
                  <button type="button" className="dm-primary-action" disabled={plan.maxBatches < 1} onClick={() => setQuantity('refine')}>
                    Refine {node.name}
                  </button>
                </div>
              )}
              {onChange && !playerView && (
                <form className="essence-recipe-form" onSubmit={(event) => {
                  event.preventDefault()
                  onChange({ kind: 'recipe', name: node.name, cost, yield: yieldAmount })
                }}>
                  <span className="dm-inline-control">
                    <label>Cost of each ingredient <input type="number" min={1} step={1} value={cost} onChange={(event) => setCost(event.currentTarget.valueAsNumber || 0)} /></label>
                    <label>Yield <input type="number" min={1} step={1} value={yieldAmount} onChange={(event) => setYieldAmount(event.currentTarget.valueAsNumber || 0)} /></label>
                    <button type="submit" disabled={cost < 1 || yieldAmount < 1 || (cost === recipe.Cost && yieldAmount === recipe.Yield)}>Set ratio</button>
                  </span>
                  <small className="essence-note">Changes the ratio for this character only; the chart's default is {rateLabel(node)}.</small>
                </form>
              )}
            </>
          )}
        </div>

        <div className="essence-dialog-block">
          <h3>Combines into</h3>
          {into.length === 0 ? <p className="essence-note">Nothing further.</p> : (
            <>
              <div className="essence-link-row">{into.map((target) => link(target.name))}</div>
              {into.map((target) => <p className="essence-note" key={target.name}>{target.from.join(' + ')} makes {target.name} ({rateLabel(target, recipeFor(target, data.EssenceRecipes, techniques))})</p>)}
            </>
          )}
        </div>

        <div className="essence-dialog-block">
          <h3>Tempering</h3>
          {notes.length === 0 ? (
            <p className="essence-note">{holding?.Tempered ? 'Tempered, but this character has no description for it.' : 'No tempering description is recorded for this essence.'}</p>
          ) : notes.map((note) => (
            <details className="essence-detail" key={note.title} open>
              <summary><strong>{note.title}</strong></summary>
              {toTempParagraphs(note.text).map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
            </details>
          ))}
        </div>
      </section>

      {quantity && onChange && (
        <QuantityDialog
          title={quantity === 'refine' ? `Refine ${node.name}` : `${quantity === 'add' ? 'Add' : 'Remove'} ${node.name}`}
          label={quantity === 'refine' ? 'Batches' : 'Quantity'}
          hint={quantity === 'refine' && plan ? (batches) => `Spends ${plan.inputs.map((input) => `${(input.cost * batches).toLocaleString()} ${input.name}`).join(' + ')} to make ${(plan.produced * batches).toLocaleString()} ${node.name}.` : undefined}
          max={quantity === 'remove' ? amount : quantity === 'refine' ? plan?.maxBatches : undefined}
          askNote={playerView}
          confirmLabel={quantity === 'add' ? 'Add' : quantity === 'remove' ? 'Remove' : 'Refine'}
          onCancel={() => setQuantity(null)}
          onConfirm={(value, note) => {
            setQuantity(null)
            if (quantity === 'refine') onChange({ kind: 'refine', name: node.name, batches: value, note })
            else onChange({ name: node.name, delta: quantity === 'add' ? value : -value, note })
          }}
        />
      )}
    </div>
  )
}

const toTempParagraphs = (text: string): string[] =>
  text.split(/\n\s*\n/).map((paragraph) => paragraph.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean)

export default function EssenceTree({
  data,
  role,
  onChange,
}: {
  data: EssenceCharacterData
  role: 'player' | 'dm'
  onChange?: (change: EssenceChange) => void
}) {
  const holdings: EssenceHolding[] = data.Essences
  const techniques = data.Techniques
  const [selected, setSelected] = useState<string | null>(null)
  const held = new Map(holdings.map((holding) => [essenceHoldingName(holding.Name), holding]))
  const visibleNodes = NODES.filter((node) => held.has(node.name))
  const edges = visibleNodes.flatMap((child) => child.from.filter((name) => held.has(name)).map((name) => ({ parent: byName.get(name)!, child })))
  const selectedNode = selected && held.has(selected) ? byName.get(selected) : undefined
  const fontHolding = data.Zodiac.Essence ? held.get(essenceHoldingName(data.Zodiac.Essence)) : undefined
  const fontRatePerMinute = data.Zodiac.FontRatePerMinute ?? 0.1
  const fontWeekProduction = Math.round(FONT_WEEK_MINUTES * fontRatePerMinute)

  return (
    <section className="essence-panel essence-tree-panel">
      <div className="essence-tree-title-row">
        <h2>Essences</h2>
        {onChange && fontHolding && data.Zodiac.FontKind && <button
          type="button"
          className="essence-font-production"
          title={`${data.Zodiac.FontKind} Font: ${data.Zodiac.Essence}\nFont rate: ${fontRatePerMinute} per minute\n10,080 minutes × ${fontRatePerMinute} = ${fontWeekProduction.toLocaleString()}`}
          onClick={() => onChange({ name: essenceHoldingName(fontHolding.Name), delta: fontWeekProduction, note: `One week of ${data.Zodiac.Essence} font production at ${fontRatePerMinute} per minute` })}
        >
          <CalendarPlus size={16} aria-hidden="true" />
          <span>Add 1 week <small>{data.Zodiac.Essence} · +{fontWeekProduction.toLocaleString()}</small></span>
        </button>}
      </div>
      <p className="essence-note">
        Refinement combines 100 of two essences into 1 of the next tier; 10,000 Fire refines into 1 Magma, Magma refines into Dragon normally at 10,000:1 (500:1 with Tempered By: Dragon), Miracle into Absolution at 50:1, and Harmony converts to Breach at 1:1. Open an essence to refine it from what you hold{role === 'dm' ? ' or to change its ratio for this character' : ''}. T marks a Tempered essence.
      </p>
      <div className="essence-tree-scroll">
        <div className="essence-tree-heads" style={{ width: WIDTH }}>
          {[1, 2, 3, 4, 5].map((tier) => <span key={tier} style={{ left: (tier - 1) * (NODE_W + GAP_X), width: NODE_W }}>Tier {tier}</span>)}
        </div>
        <div className="essence-tree" style={{ width: WIDTH, height: HEIGHT }}>
          <svg className="essence-tree-lines" width={WIDTH} height={HEIGHT} aria-hidden="true">
            {edges.map(({ parent, child }) => (
              <path key={`${parent.name}-${child.name}`} d={edgePath(parent, child)} className={(held.get(parent.name)?.Amount ?? 0) > 0 && (held.get(child.name)?.Amount ?? 0) > 0 ? 'lit' : undefined} />
            ))}
          </svg>
          <ul className="essence-tree-nodes">
            {visibleNodes.map((node) => {
              const holding = held.get(node.name)
              const amount = holding?.Amount ?? 0
              const markers = holding ? essenceHoldingMarkers(holding) : []
              return (
                <li key={node.name} style={{ left: left(node), top: top(node), width: NODE_W, height: NODE_H }}>
                  <button
                    type="button"
                    className={`essence-node tier-${node.tier}${amount === 0 ? ' empty' : ''}${holding?.Tempered ? ' tempered' : ''}`}
                    style={{ background: node.color, color: textOn(node.color) }}
                    title={node.from.length > 0 ? `${node.from.join(' + ')} (${rateLabel(node, recipeFor(node, data.EssenceRecipes, techniques))})` : 'Base essence'}
                    aria-label={`${node.name}: ${amount}${markers.length ? `, sheet markers ${markers.join(', ')}` : ''}`}
                    onClick={() => setSelected(node.name)}
                  >
                    <span className="essence-node-label">
                      <strong>{node.name}</strong>
                      {markers.length > 0 && <span className="essence-node-markers" aria-hidden="true">
                        {markers.map((marker) => <span className="essence-node-marker" data-marker={marker} key={marker} title={marker}>{marker}</span>)}
                      </span>}
                    </span>
                    <span className="essence-node-amount">{amount.toLocaleString()}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      </div>
      {selectedNode && (
        <EssenceDialog
          node={selectedNode}
          data={data}
          techniques={techniques}
          playerView={role === 'player'}
          onSelect={setSelected}
          onChange={onChange}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  )
}
