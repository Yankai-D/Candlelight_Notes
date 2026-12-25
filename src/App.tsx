import { RegenerateModal } from './components/RegenerateModal'
import { readerPersistence } from './readerPersistence'
import { sourceFigures } from './sourceFigures'
import { ImportModal } from './components/ImportModal'
import { hydrateMaterial, placeImportedMaterial } from '../shared/material-ingestion.mjs'
import { bundleForDocument } from '../shared/folders.mjs'
import { HelpModal, type HelpAction } from './components/HelpModal'
import { Onboarding } from './components/Onboarding'
import { BrandMark } from './components/BrandMark'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { legacyPaperRoute, legacySections, routePosition } from '../shared/paper-route.mjs'
import { paperGaps, unresolvedPaperGaps } from '../shared/paper-gaps.mjs'
import { brand } from '../shared/brand.mjs'
import { materialAccept, richMaterial } from '../shared/material-formats.mjs'
import './import.css'
import type { Editor, JSONContent } from '@tiptap/core'
import { ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUp, BookOpen, Library, Check, ChevronDown, ChevronRight, CircleHelp, Clock3, FilePlus2, FileText, Focus, History, Leaf, LoaderCircle, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings2, Sparkles, Sprout, StickyNote, Trash2, Upload, X } from 'lucide-react'
import { SourceReader } from './components/SourceContext'
import { ContinuousNotes } from './components/ContinuousNotes'
import { insertionDepth } from './slipSelection'
import { applyOverview, canMakeOverview, overviewSample, overviewText } from '../shared/paper-overview.mjs'
import { localArxivLink } from '../shared/overview-copy.mjs'
import { ReadingToolbar } from './components/ReadingToolbar'
import { applyVisualTheme, readVisualTheme, saveVisualTheme, type VisualTheme } from './theme'
import { ReadingRoute } from './components/ReadingRoute'
import { LibraryHome, type LibraryFilter } from './components/LibraryHome'
import { AppNavigation, WorkspaceBrand, WorkspaceHeader } from './components/AppShell'
import { LearningControls } from './components/LearningControls'
import { KnowledgeModal } from './components/KnowledgeModal'
import { TemplateStyleModal as CourseStyleModal } from './components/TemplateStyleModal'
import { SettingsModal } from './components/SettingsModal'
import { DiscoverNotesModal } from './components/DiscoverNotesModal'
import { MaintenanceModal } from './components/MaintenanceModal'
import { GenerationRecordsModal } from './components/GenerationRecordsModal'
import { Activity } from 'lucide-react'
import { GenerationProgress, type GenerationProgressValue } from './components/GenerationProgress'
import { generationSession, observedGeneration } from '../shared/generation-progress.mjs'
import { ConflictModal } from './components/ConflictModal'
import { SourceRepair } from './components/SourceRepair'
import { StorageLocation } from './components/StorageLocation'
import { templateRoutingRequest, selectedTemplate } from '../shared/template-routing.mjs'
import { Modal } from './components/Modal'
import { hydrateDemoSources } from './demo'
import * as storage from './storage'
import { applyResult, markdown, paragraph, textOf, uid, withIds } from '../shared/document.mjs'
import { collectReadingLayout, locateReading, sourceAt } from '../shared/reading.mjs'
import { mergeLibrary, orderLibraryDocuments } from '../shared/library.mjs'
import { defaultKnowledge, learnerProfile } from '../shared/learning.mjs'
import { collectionSchema, reconcileCollection, updateCollectionItem } from '../shared/collection.mjs'
import { organizationInput, treeFingerprint, validateTree } from '../shared/study-tree.mjs'
import { defaultEditInstruction, defaultGenerationInstruction } from '../shared/learning-templates.mjs'
import { defaultLearningIntent, normalizeLearningIntent } from '../shared/learning-intent.mjs'
import { commitNotebook, ensureNotebooks, selectNotebook, reviseNotebook, repairPaperNotebook, restoreNotebookVersion, notebookSettings, notebookLabel, notebookKey, notebookStatus } from '../shared/notebooks.mjs'
import { prepareDocument, remainingChapters } from '../shared/preparation.mjs'
import { nameResultSchema, namingSample, namingStatus, originalName, setNoteName } from '../shared/note-naming.mjs'
import { deferredSummary, preparationErrors } from '../shared/note-recovery.mjs'
import { localFetch, readLocalJSON } from '../shared/local-api.mjs'
import { applyBundlePlan, bundlePlanRequest, bundleMaterials, captureBundleContext, contextForMaterial, createBundleNote } from '../shared/bundle-context.mjs'
import { repairFormulaDocument } from '../shared/formula-layout.mjs'
import { upgradeMathDocument } from '../shared/math-references.mjs'
import { mathText } from '../shared/math-syntax.mjs'
import { resultRendering, upgradeNoteFormat } from '../shared/note-format.mjs'
import type { Collection, EditRequest, Knowledge, LearnerProfile, LearningSettings, LearningDocument, ModelConfig, SelectionContext, SourcePosition, WorkflowReview } from './types'

type ModalName = 'import' | 'discover' | 'maintenance' | 'records' | 'conflict' | 'settings' | 'startup-settings' | 'storage-settings' | 'naming-settings' | 'choose-reader' | 'course-style' | 'history' | 'source' | 'references' | 'reference-source' | 'intent' | 'help' | 'knowledge' | 'regenerate' | null
const NotePreview = lazy(() => import('./components/NotePreview').then(module => ({ default: module.NotePreview })))
type Pending = { request: EditRequest; result: any; selection: SelectionContext | null; model: string }
const initialConfig: ModelConfig = { baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', configured: false, token: '' }
const initialContext: SelectionContext & { chapterId: string } = { chapterId: '', from: 1, to: 1, text: '', anchorId: '', label: '' }

function download(name: string, content: string, mime = 'text/markdown;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
async function copyOverview(text: string) {
  try { await navigator.clipboard.writeText(text); return true } catch {
    // Some desktop sessions deny asynchronous clipboard permission.
    const previous = document.activeElement
    const field = document.createElement('textarea')
    field.readOnly = true
    field.value = text
    field.style.cssText = 'position:fixed;top:0;left:-9999px'
    document.body.append(field)
    try { field.select(); return document.execCommand('copy') }
    catch { return false }
    finally {
      field.remove()
      if (previous instanceof HTMLElement) previous.focus({ preventScroll:true })
    }
  }
}
function snapshot(doc: LearningDocument, label: string): LearningDocument {
  return { ...doc, versions: [{ id: uid(), time: Date.now(), label, chapters: structuredClone(doc.chapters) }, ...doc.versions].slice(0, 20) }
}

export default function App() {
  const [documents, setDocuments] = useState<LearningDocument[]>([])
  const [activeId, setActiveId] = useState('')
  const [automaticNaming, setAutomaticNaming] = useState(true)
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<'library' | 'tree' | 'reader'>('library')
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>({ folder: 'all', status: 'all', query: '' })
  const [importFolderId, setImportFolderId] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [removing, setRemoving] = useState(false)
  const deletionJob = useRef(false)
  const [collection, setCollection] = useState<Collection>({ version: 1, folders: [], items: {} })
  const collectionRef = useRef(collection); collectionRef.current = collection
  const collectionWrites = useRef<Promise<void>>(Promise.resolve())
  const [organizing, setOrganizing] = useState(false)
  const [organizeError, setOrganizeError] = useState('')
  const organizationJob = useRef<AbortController | null>(null)
  const [loadError, setLoadError] = useState('')
  const [saved, setSaved] = useState('已保存到本机')
  const [saveError, setSaveError] = useState('')
  const [conflicts,setConflicts] = useState<string[]>([])
  const [resolving,setResolving] = useState('')
  const [config, setConfig] = useState<ModelConfig>(initialConfig)
  const [configReady, setConfigReady] = useState(false)
  const [readingChoice, setReadingChoice] = useState<{id:string;chapterId?:string}|null>(null)
  const [modal, setModal] = useState<ModalName>(null)
  const [missingDocument, setMissingDocument] = useState<{ id: string; title: string; paths: string[]; canRead: boolean } | null>(null)
  const [importLocation, setImportLocation] = useState<{ title: string; directory: string; resolve: (path: string | null) => void } | null>(null)
  const [toast, setToast] = useState('')
  const [context, setContext] = useState(initialContext)
  const [instruction, setInstruction] = useState('')
  const [action, setAction] = useState<EditRequest['action']>('explain')
  const [scope, setScope] = useState<EditRequest['scope']>('selection')
  const [busy, setBusy] = useState('')
  const [generationProgress, setGenerationProgress] = useState<{ key: string; value: GenerationProgressValue } | null>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<Pending | null>(null)
  const [focused, setFocused] = useState(false)
  const [readOnly, setReadOnly] = useState(false)
  const [showExport, setShowExport] = useState(false)
  const [showSidebar, setShowSidebar] = useState(false)
  const [progress, setProgress] = useState(0)
  const [chapterProgress, setChapterProgress] = useState(0)
  const [sourcePosition, setSourcePosition] = useState<SourcePosition>({ page: 1, fraction: 0, quote: '', approximate: false })
  const [sourceOverride, setSourceOverride] = useState<number | null>(null)
  const [referenceSource, setReferenceSource] = useState<LearningDocument | null>(null)
  const [editorEpoch, setEditorEpoch] = useState(0)
  const [exporting, setExporting] = useState(false)
  const [fontSize, setFontSize] = useState(17)
  const [theme, setTheme] = useState<VisualTheme>(readVisualTheme)
  useEffect(() => { applyVisualTheme(theme) }, [theme])
  const [knowledge, setKnowledge] = useState<Knowledge>(defaultKnowledge)
  const [onboarding, setOnboarding] = useState<'profile' | 'connection' | null>('profile')
  const [onboardingBusy, setOnboardingBusy] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const preparationJob = useRef(false)
  const editors = useRef(new Map<string, Editor>())
  const restoredDocument = useRef('')
  const scrollFrame = useRef(0)
  const chapterNavigation = useRef<{ id: string; top: number; blockId?: string } | null>(null)
  const article = useRef<HTMLElement | null>(null)
  const promptInput = useRef<HTMLTextAreaElement>(null)
  const abort = useRef<AbortController | null>(null)
  const docsRef = useRef(documents); docsRef.current = documents
  const activeRef = useRef(activeId); activeRef.current = activeId
  const configRef = useRef(config); configRef.current = config
  const modalRef = useRef(modal); modalRef.current = modal
  const importStop = useRef<(()=>void)|null>(null)
  const backgroundImport = useRef(false)
  const doc = documents.find(d => d.id === activeId)
  const canRegenerate = Boolean(doc?.preparation || doc?.chapters.some(c => c.status === 'ready'))
  const docRef = useRef(doc); docRef.current = doc
  const overviewCopyRequest = useRef<AbortController | null>(null)
  const desktopBusy = useRef(false); desktopBusy.current = importing || removing || !!busy || preparing || organizing || exporting || !!pending || onboardingBusy
  const oldOutline = useMemo(() => legacySections(doc), [doc?.pages, doc?.activeNotebookId, doc?.chapters[0]?.title])
  const projection = useMemo(() => legacyPaperRoute(doc, oldOutline), [oldOutline, doc?.chapters])
  const gaps = useMemo(() => paperGaps(doc), [doc?.pages, doc?.chapters, doc?.storageIssue])
  const missingNumbers = useMemo(() => unresolvedPaperGaps(doc && projection ? { ...doc, chapters:projection.route } : doc, gaps), [doc?.chapters, projection, gaps])
  const noteCount = useMemo(() => {
    const count = (node: JSONContent): number => node.type === 'explanation' ? 1 :
      node.content?.reduce((total,child) => total + count(child), 0) || 0
    return doc?.chapters.reduce((total,c) => total + count(c.content), 0) || 0
  }, [doc?.chapters])
  const chapterIndex = doc ? Math.max(0, doc.chapters.findIndex(c => c.id === doc.currentChapter)) : 0
  const displayChapters = (projection?.chapters || doc?.chapters) as LearningDocument['chapters'] | undefined
  const positionInRoute = routePosition(projection?.route, chapterIndex, doc?.chapters[chapterIndex], doc?.readingAnchor, chapterProgress)
  const chapter = projection?.route[positionInRoute.index] ? { ...doc!.chapters[chapterIndex], title: projection.route[positionInRoute.index].title } : doc?.chapters[chapterIndex]

  const notify = useCallback((message: string) => setToast(message), [])
  const [readerWrites] = useState(() => readerPersistence({
    save: storage.saveDocument, remember: storage.saveReadingPosition,
    onConflicts: setConflicts,
    status(state, error) {
      setSaved(state === 'saving' ? '保存中…' : state === 'saved' ? '已保存到本机' :
        (error as {code?:string})?.code==='NOTE_WRITE_CONFLICT' ? '保存失败，磁盘版本已变化' : '保存失败，请立即导出备份')
      if (state !== 'saving') setSaveError(error?.message || '')
    },
    positionError: () => notify('未能记录阅读位置，笔记正文不受影响。'),
  }))
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 4500); return () => clearTimeout(timer) }, [toast])
  useEffect(() => {
    void (async () => {
      try {
        let stored = (await storage.readDocuments()).map(hydrateDemoSources)
        stored = await Promise.all(stored.map(async document => {
          if (document.storageIssue) return document
          const upgraded = upgradeMathDocument(upgradeNoteFormat(repairFormulaDocument(normalizeLearningIntent(document))))
          const repaired = ensureNotebooks(upgraded) as LearningDocument
          // JSON restores the active notebook and its top-level content as
          // separate objects. Reconnecting them in memory isn't a migration.
          if (upgraded !== document || repaired.chapters !== upgraded.chapters || repaired.notebookDefaultsVersion !== document.notebookDefaultsVersion ||
            repaired.activeNotebookId !== document.activeNotebookId || !document.notebooks?.[document.activeNotebookId!]) {
            await storage.saveDocument(repaired)
          }
          return repaired
        }))
        const catalog = await localFetch('/api/library').then(readLocalJSON).catch(() => null)
        const removed = await storage.getPreference('removed-library-papers') || []
        const merged = mergeLibrary(stored, Array.isArray(catalog?.documents) ? catalog.documents : [], removed)
        await Promise.all(merged.added.map((paper: LearningDocument) => storage.saveDocument(ensureNotebooks(paper) as LearningDocument)))
        stored = merged.documents.map((paper: LearningDocument) => paper.storageIssue ? paper : ensureNotebooks(paper) as LearningDocument)
        const last = await storage.getPreference('active-document')
        const size = await storage.getPreference('font-size')
        const savedTheme = await storage.getPreference('visual-theme')
        setAutomaticNaming((await storage.getPreference('automatic-note-naming')) !== false)
        if (['sage','dark','light'].includes(savedTheme)) { setTheme(savedTheme); saveVisualTheme(savedTheme) }
        const learner = await storage.readLearner()
        setKnowledge(learner.knowledge); setOnboarding(learner.step)
        const organization = reconcileCollection(await storage.getPreference('collection'), stored, learner.knowledge) as Collection
        await storage.setPreference('collection', organization)
        setCollection(organization); collectionRef.current = organization
        setDocuments(stored); setActiveId(stored.some(d => d.id === last) ? last : stored[0]?.id || '')
        if (size) setFontSize(size)
      } catch (error) { setLoadError(`无法打开本机资料库：${(error as Error).message}。原数据已保留，请检查保存位置后重新打开。`) }
      finally { setLoading(false) }
    })()
    localFetch('/api/config').then(readLocalJSON).then(setConfig).catch(() => notify(window.pangzhuDesktop ? '应用连接暂时不可用，请保存笔记后重新打开。' : '模型服务未连接。阅读与编辑仍可使用，请检查本地服务。')).finally(()=>setConfigReady(true))
  }, [notify])
  useEffect(() => {
    const flush = () => { if (!deletionJob.current) void readerWrites.flush('navigation').catch(() => {}) }
    const warn = (event: BeforeUnloadEvent) => {
      if (readerWrites.unresolved()) { event.preventDefault(); event.returnValue = '' }
    }
    window.addEventListener('beforeunload', warn)
    window.addEventListener('pagehide', flush)
    const visibility = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', visibility)
    return () => { window.removeEventListener('beforeunload', warn); window.removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', visibility) }
  }, [])
  useEffect(() => { if (activeId) void storage.setPreference('active-document', activeId) }, [activeId])
  useEffect(() => {
    const handler = () => { if (!importStop.current && modalRef.current !== 'import') setModal('import') }
    window.addEventListener('pangzhu:import', handler)
    return () => window.removeEventListener('pangzhu:import', handler)
  }, [])
  useEffect(() => {
    const handler = () => { if (modalRef.current !== 'import') setModal('help') }
    const shortcut = (event: KeyboardEvent) => { if (event.key === 'F1') { event.preventDefault(); handler() } }
    window.addEventListener('pangzhu:help', handler); window.addEventListener('keydown', shortcut)
    return () => { window.removeEventListener('pangzhu:help', handler); window.removeEventListener('keydown', shortcut) }
  }, [])
  useEffect(() => window.pangzhuDesktop?.onCloseRequest(async phase => {
    if (phase === 'status') return { busy: desktopBusy.current || deletionJob.current }
    abort.current?.abort(); organizationJob.current?.abort(); importStop.current?.()
    const deadline = Date.now() + 10000
    while (importStop.current || preparationJob.current || abort.current || organizationJob.current || deletionJob.current) {
      if (Date.now() > deadline) throw new Error('任务仍在保存，请稍后再退出。')
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    await collectionWrites.current
    await readerWrites.flush()
    await storage.flushWrites()
    return {}
  }), [])
  useEffect(() => {
    const handler = (e: Event) => {
      const page = (e as CustomEvent<number>).detail
      if (docRef.current && page >= 1 && page <= docRef.current.pages.length) {
        setSourceOverride(page); setModal('source')
      }
    }
    window.addEventListener('source-page', handler)
    return () => window.removeEventListener('source-page', handler)
  }, [])
  useEffect(() => {
    setContext(initialContext); setPending(null); setError(''); setSourceOverride(null)
    const root = article.current
    if (root && chapterNavigation.current) root.scrollTo({ top: root.scrollTop, behavior: 'instant' })
    chapterNavigation.current = null
    restoredDocument.current = ''
  }, [activeId, doc?.activeNotebookId])
  useEffect(() => {
    if (!doc || !article.current || restoredDocument.current === notebookKey(doc) || !doc.chapters.every(c => { const editor = editors.current.get(notebookKey(doc, c.id)); return editor && !editor.isDestroyed })) return
    restoredDocument.current = notebookKey(doc)
    const anchor = doc.readingAnchor
    const targetId = anchor?.chapterId || doc.currentChapter
    const section = Array.from(article.current.querySelectorAll<HTMLElement>('[data-note-chapter]')).find(el => el.dataset.noteChapter === targetId)
    if (!section) return
    const block = anchor?.blockId ? Array.from(section.querySelectorAll<HTMLElement>('[data-block-id]')).find(el => el.dataset.blockId === anchor.blockId) : null
    const target = block || section
    const offset = block ? block.getBoundingClientRect().height * (anchor?.fraction || 0) - 86 : -32
    // A new edition has a currentChapter but no explicit reading destination.
    // Leave the title and generation controls above chapter one in view.
    const atStart = !anchor && targetId === doc.chapters[0].id
    const top = atStart ? 0 : Math.max(0, target.getBoundingClientRect().top - article.current.getBoundingClientRect().top + article.current.scrollTop + offset)
    // A chapter index opens at the heading. Keep that explicit choice while
    // the editors finish mounting, just as for a click in the reading route.
    // Wheel, touch and keyboard input release the navigation normally.
    if (!block) chapterNavigation.current = { id: targetId, top }
    if (atStart) setProgress(0)
    article.current.scrollTo({ top, behavior: 'instant' })
    const current = doc.chapters.find(c => c.id === targetId) || doc.chapters[0]
    setSourcePosition(sourceAt(current, anchor?.blockId, anchor?.fraction || 0))
    setChapterProgress(0)
  }, [activeId, editorEpoch, doc, view])
  useEffect(() => () => { cancelAnimationFrame(scrollFrame.current); organizationJob.current?.abort() }, [])
  useEffect(() => {
    const current = docRef.current
    if (!onboarding && view === 'reader' && !loading && !modal && config.configured && current && current.sourceState !== 'deferred' && current.readingPolicy !== 'manual' && remainingChapters(current).length > 0 && !current.preparation && !preparationJob.current) void generateRemaining(current)
  }, [onboarding, view, loading, activeId, doc?.activeNotebookId, doc?.preparation, config.configured, modal])
  useEffect(() => {
    const keyboard = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !modal) { e.preventDefault(); promptInput.current?.focus() }
      if (e.key === 'Escape' && !modal) { setPending(null); setShowExport(false) }
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [modal])

  function mutate(update: (doc: LearningDocument) => LearningDocument, kind: 'edit' | 'position' = 'edit') {
    const current = docRef.current
    if (!current || current.id !== activeRef.current || deletionJob.current) return
    const next = commitNotebook(update(current)) as LearningDocument
    if (current === next) return
    docRef.current = next
    docsRef.current = docsRef.current.map(d => d.id === next.id ? next : d)
    setDocuments(docsRef.current)
    if (kind === 'position') readerWrites.move(next)
    else readerWrites.edit(next)
  }
  function changeContent(chapterId: string, content: JSONContent, identity: string) {
    if (!docRef.current || notebookKey(docRef.current) !== identity) return
    mutate(d => ({ ...d, revision: d.revision + 1, updatedAt: Date.now(), chapters: d.chapters.map(c => c.id === chapterId ?
      { ...c, content, overview: c.overview === 'draft' ? undefined : c.overview, status: textOf(content).trim() ? 'ready' : c.status } : c) }))
  }
  function followReading() {
    const root = article.current, current = docRef.current
    if (!root || !current || restoredDocument.current !== notebookKey(current) || root.clientHeight <= 0) return
    const location = locateReading(current.chapters, collectReadingLayout(root), root.scrollTop, root.clientHeight, root.scrollHeight, current.kind === 'pdf')
    if (!location) return
    setProgress(location.progress * 100)
    const navigation = chapterNavigation.current
    if (navigation) {
      const destination = Math.max(0, Math.min(navigation.top, root.scrollHeight - root.clientHeight))
      // Intermediate smooth-scroll frames must not undo the explicit chapter
      // choice. A short last chapter may never reach the reading line; keep its
      // heading selected until the reader takes over scrolling again.
      if (Math.abs(root.scrollTop - destination) > 1 || location.chapterId !== navigation.id ||
          (navigation.blockId && navigation.blockId !== location.blockId)) return
      chapterNavigation.current = null
    }
    setChapterProgress(location.chapterProgress)
    setSourcePosition({ ...location.source, readingOffset: root.scrollTop })
    setSourceOverride(null)
    // Reading position can lag behind a pointer selection at a chapter boundary.
    // A highlighted passage belongs to its own editor until submitted or cleared.
    setContext(prev => prev.chapterId && !prev.text && prev.chapterId !== location.chapterId ? initialContext : prev)
    const anchor = root.scrollTop <= 1 && location.chapterId === current.chapters[0].id ? undefined :
      { chapterId: location.chapterId, blockId: location.blockId, fraction: Math.round(location.withinBlock * 100) / 100 }
    mutate(d => d.currentChapter === location.chapterId && d.currentPage === location.source.page && JSON.stringify(d.readingAnchor) === JSON.stringify(anchor) ? d : ({ ...d, currentChapter: location.chapterId, currentPage: location.source.page, readingAnchor: anchor }), 'position')
  }
  function scheduleReading() {
    cancelAnimationFrame(scrollFrame.current)
    scrollFrame.current = requestAnimationFrame(followReading)
  }
  function interruptChapterNavigation() {
    if (!chapterNavigation.current) return
    chapterNavigation.current = null
    const root = article.current
    if (root) root.scrollTo({ top: root.scrollTop, behavior: 'instant' })
    scheduleReading()
  }
  function selectInChapter(id: string, selection: SelectionContext) {
    setContext({ ...selection, chapterId: id })
    const target = docRef.current?.chapters.find(c => c.id === id)
    if (target) {
      const source = sourceAt(target, selection?.anchorId || docRef.current?.readingAnchor?.blockId, 0)
      setSourcePosition(source)
      mutate(d => ({ ...d, currentChapter: id, currentPage: source.page, readingAnchor: { chapterId: id, blockId: selection?.anchorId || '', fraction: 0 } }), 'position')
    }
  }
  async function api(path: string, body: unknown, signal?: AbortSignal, observe?: (value: any) => void) {
    const post = async (target: string, input: unknown, requestSignal?: AbortSignal) => {
      const response = await localFetch(target, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Reading-Tree-Token': configRef.current.token }, body: JSON.stringify(['/api/edit', '/api/generation-progress'].includes(target) ? { ...(input as object), workspaceToken: configRef.current.workspaceToken } : input), signal: requestSignal })
      return readLocalJSON(response)
    }
    return path === '/api/edit' && observe && configRef.current.generationProgressVersion === 1
      ? observedGeneration(post, body, signal, observe) : post(path, body, signal)
  }
  async function saveCollection(value: Collection) {
    const next = collectionSchema.parse(value) as Collection
    const previous = collectionRef.current
    collectionRef.current = next; setCollection(next)
    const write = collectionWrites.current.catch(() => {}).then(() => storage.setPreference('collection', next)).then(() => {})
    collectionWrites.current = write
    try { await write } catch { if (collectionRef.current === next) { collectionRef.current = previous; setCollection(previous) }; throw new Error('资料库整理未能保存，请检查本机存储空间与写入权限。') }
  }
  async function importIdealSource(resource: { filename: string; data: string; url: string; title: string; sourceId: string; intent: string }) {
    if (busy || preparationJob.current) throw new Error('请先暂停当前笔记整理，再导入资料。')
    const links = await storage.getPreference('ideal-source-links') || {}
    const { idealSourceIdentity } = await import('../shared/ideal-tree.mjs')
    const identity = idealSourceIdentity(resource.url)
    const linked = docsRef.current.find(d => d.id === links[resource.sourceId] || identity && (d.id === links[identity] || idealSourceIdentity(originalName(d).subtitle?.replace(/^来源：/, '')) === identity))
    if (linked) { switchDocument(linked.id); return linked.id }
    const directory = await confirmImportLocation(resource.title)
    const bytes = Uint8Array.from(atob(resource.data), c => c.charCodeAt(0))
    const file = new File([bytes], resource.filename, { type: /\.pdf$/i.test(resource.filename) ? 'application/pdf' : 'text/plain' })
    const { importMaterial } = await import('./pdf')
    const imported = await importMaterial(file, resource.intent, notify)
    const material = ensureNotebooks({ ...imported, title: resource.title, subtitle: `来源：${resource.url}` }) as LearningDocument
    await storage.importDocument(material, file, directory)
    const next = orderLibraryDocuments([material, ...docsRef.current]) as LearningDocument[]
    await saveCollection(reconcileCollection(collectionRef.current, next, knowledge) as Collection)
    await storage.setPreference('ideal-source-links', { ...links, [resource.sourceId]: material.id, ...(identity ? { [identity]: material.id } : {}) })
    docsRef.current = next; setDocuments(next); switchDocument(material.id)
    notify('资料已导入，学习目标已带入这份笔记')
    return material.id
  }
  function showLibrary(next: 'library' | 'tree' = 'library') {
    if (busy && !(preparationJob.current && next === 'library')) { notify('请先暂停当前 AI 请求，再切换页面。'); return }
    void readerWrites.flush('navigation').catch(error => { setView('reader'); notify(error.message) })
    restoredDocument.current = ''; setModal(null); setView(next); setShowSidebar(false)
  }
  async function confirmImportLocation(title: string) {
    const settings = await storage.storageSettings()
    if (!settings.enabled) return undefined
    const directory = await new Promise<string | null>(resolve => setImportLocation({ title, directory: settings.directory!, resolve }))
    if (directory === null) throw new Error('已取消导入。')
    return directory
  }
  async function showDiscovery() {
    if (desktopBusy.current) { notify('请先完成或暂停当前任务，再识别已有笔记。'); return }
    try { await readerWrites.flush(); await storage.flushWrites(); setModal('discover') }
    catch (error) { notify((error as Error).message) }
  }
  async function refreshDiscovered(ids: string[]) {
    const found = await storage.readDocuments()
    const next = orderLibraryDocuments(found.map(document => document.storageIssue ? document : ensureNotebooks(document))) as LearningDocument[]
    await saveCollection(reconcileCollection(collectionRef.current, next, knowledge) as Collection)
    const removed: string[] = await storage.getPreference('removed-library-papers') || []
    await storage.setPreference('removed-library-papers', removed.filter(id => !ids.includes(id)))
    docsRef.current = next; setDocuments(next); docRef.current = next.find(document => document.id === activeRef.current)
    setView('library'); setLibraryFilter({ folder: 'all', status: 'all', query: '' })
    notify(ids.length ? `已识别并加入 ${ids.length} 份笔记，原有正文与阅读版本已保留` : '识别目录已记住')
  }
  async function removeDocument(id: string, mode: 'record' | 'trash' | boolean = 'record') {
    const result = await removeDocuments([id], mode === 'trash' ? 'trash' : 'record')
    if (result.failed.length) throw new Error(result.failed[0].message)
  }
  async function removeDocuments(ids: string[], mode: 'record' | 'trash', onProgress?: (completed: number) => void) {
    if (deletionJob.current) throw new Error('正在处理已选项目，请等待完成。')
    if (busy || organizing || importing || preparationJob.current) throw new Error('请先完成或暂停当前任务，再移除资料。')
    const targets = [...new Set(ids)].filter(id => docsRef.current.some(document => document.id === id))
    const result: { removed: string[]; failed: { id: string; message: string }[] } = { removed: [], failed: [] }
    if (!targets.length) return result
    deletionJob.current = true; setRemoving(true)
    try {
      await collectionWrites.current
      await readerWrites.flush()
      await storage.flushWrites()
      for (const [index, id] of targets.entries()) {
        try {
          try { await storage.retireDocument(id, mode) }
          catch (error) {
            // A reply can be lost after a durable commit. Confirm the catalog
            // before offering a retry or retaining a now-removed active note.
            const stored = await storage.readDocuments().catch(() => null)
            if (!stored || stored.some(document => document.id === id)) throw error
          }
          const remaining = docsRef.current.filter(document => document.id !== id)
          const items = { ...collectionRef.current.items }; delete items[id]
          collectionRef.current = { ...collectionRef.current, items }; setCollection(collectionRef.current)
          docsRef.current = remaining; setDocuments(remaining)
          if (id === activeRef.current) {
            const next = remaining.find(document => !targets.includes(document.id)) || remaining[0]
            activeRef.current = next?.id || ''; docRef.current = next; setActiveId(activeRef.current)
          }
          result.removed.push(id)
        } catch (error) { result.failed.push({ id, message: (error as Error).message || '移除未完成，请重试。' }) }
        onProgress?.(index + 1)
      }
      if (result.removed.length) notify(`已${config.fileStorage && mode === 'trash' ? '移入回收站' : '移除'} ${result.removed.length} 项${result.failed.length ? `，${result.failed.length} 项未完成` : config.fileStorage ? ' · 可在资料备份与恢复中找回' : ''}`)
      return result
    } finally { deletionJob.current = false; setRemoving(false) }
  }
  async function showMaintenance() {
    if (desktopBusy.current) { notify('请先完成或暂停当前任务，再备份或恢复。'); return }
    try { await readerWrites.flush(); await collectionWrites.current; await storage.setPreference('visual-theme', theme); await storage.flushWrites(); setModal('maintenance') }
    catch (e) { notify((e as Error).message) }
  }
  async function saveTitle(before: LearningDocument, name: string | null | object, signal?: AbortSignal) {
    const { id } = before
    await readerWrites.flush({id})
    signal?.throwIfAborted()
    const current = docsRef.current.find(document => document.id === id)
    if (!current || current.title !== before.title || current.subtitle !== before.subtitle ||
        current.revision !== before.revision || current.activeNotebookId !== before.activeNotebookId)
      throw new Error('资料或名称已经变化，已跳过。')
    if (current.storageIssue || readerWrites.hasConflict(id)) throw new Error('请先解决文件或保存冲突。')
    const next = setNoteName(current, name) as LearningDocument
    await storage.saveDocument(next)
    docsRef.current = docsRef.current.map(document => document.id !== id ? document : document === current ? next :
      { ...document, title: next.title, subtitle: next.subtitle, naming: next.naming, library: next.library })
    setDocuments(docsRef.current)
    if (activeRef.current === id) docRef.current = docsRef.current.find(d => d.id === id)
    return next
  }
  async function renameDocument(id: string, title: string | null) {
    if (desktopBusy.current || preparationJob.current) throw new Error('请先暂停当前任务，再修改名称。')
    const current = docsRef.current.find(document => document.id === id)
    if (!current) throw new Error('资料或笔记已不存在。')
    if (title !== null && (!title.trim() || title.length > (current.library ? 200 : 400))) throw new Error('名称为空或过长。')
    await saveTitle(current, title)
  }
  async function copyPaperOverview(current: LearningDocument, chapter: LearningDocument['chapters'][number]) {
    overviewCopyRequest.current?.abort()
    const request = new AbortController()
    overviewCopyRequest.current = request
    const workspaceToken = configRef.current.workspaceToken
    const title = typeof chapter.overview === 'object' && chapter.overview.title || current.naming?.originalTitle
    let url = localArxivLink(current)
    if (!url && title && current.kind === 'pdf') {
      const first = current.pages[0]?.text.slice(0,3200) || ''
      const header = first.match(/^[\s\S]*?\n\s*(?:abstract\b|摘要)/iu)?.[0] || first
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(4500)])
      const result = await api('/api/overview-link', { title, header, workspaceToken }, signal).catch(()=>null)
      url = result?.url || ''
    }
    if (request.signal.aborted || workspaceToken !== configRef.current.workspaceToken ||
        !docRef.current || notebookKey(docRef.current) !== notebookKey(current)) return
    const text = overviewText(chapter,current,url)
    if (!text) return notify('没有可复制的速览正文。')
    notify(await copyOverview(text) ? '已复制原文速览' : '无法访问剪贴板，请选中速览正文复制。')
  }
  async function suggestName(current: LearningDocument, signal: AbortSignal, runId: string = crypto.randomUUID()) {
    const sample = namingSample(current)
    if (!sample || readerWrites.hasConflict(current.id)) throw new Error('没有可命名的完整笔记，或存在保存冲突。')
    const generationTrace = { documentId: current.id, notebookId: current.activeNotebookId, runId }
    const data = await api('/api/note-name', { ...sample, generationTrace, workspaceToken: configRef.current.workspaceToken }, signal)
    return saveTitle(current, nameResultSchema.parse(data.result), signal)
  }
  async function writeOverview(current: LearningDocument, signal: AbortSignal, runId: string = crypto.randomUUID()) {
    const sample = overviewSample(current)
    if (!sample) return false
    setBusy('全文已保存，正在结合各章证据重写原文速览…')
    const generationTrace = { documentId: current.id, notebookId: current.activeNotebookId, runId }
    const data = await api('/api/paper-overview', { ...sample.input, generationTrace, workspaceToken: configRef.current.workspaceToken }, signal)
    signal.throwIfAborted()
    const latest = docRef.current
    if (!latest || readerWrites.hasConflict(current.id)) return false
    const updated = applyOverview(latest, sample, data.result) as LearningDocument
    const { versions } = snapshot(latest, '生成原文速览之前')
    clearSelection()
    mutate(() => ({ ...updated, versions }))
    await readerWrites.flush({ id: latest.id })
    return true
  }
  async function makeOverview() {
    const current = docRef.current
    if (!current || busy || pending || preparationJob.current || !canMakeOverview(current)) return
    if (!configRef.current.configured) { setModal('settings'); return }
    preparationJob.current = true
    setPreparing(true); setBusy('正在整理原文速览…')
    abort.current = new AbortController()
    const signal = abort.current.signal
    try {
      await readerWrites.flush({ id: current.id })
      signal.throwIfAborted()
      if (await writeOverview(current, signal)) notify('原文速览已保存，首版摘要可在修改记录中找回。')
      else notify('未找到足够的章节正文，已保留原摘要。')
    } catch {
      if (!signal.aborted) notify('速览未能保存，原笔记仍可阅读。')
    } finally { setBusy(''); setPreparing(false); preparationJob.current = false; abort.current = null }
  }
  async function nameExisting(items: LearningDocument[], controller: AbortController,
    report: (id: string, title: string, error?: string) => void) {
    if (desktopBusy.current || abort.current) throw new Error('请先完成或暂停当前任务。')
    abort.current = controller
    setBusy('正在为已生成笔记命名…')
    try {
      for (const item of items) {
        if (controller.signal.aborted) break
        try {
          const updated = await suggestName(item, controller.signal)
          report(item.id, updated.title)
        } catch (e) {
          if (controller.signal.aborted) break
          report(item.id, item.title, (e as Error).message)
        }
      }
    } finally { abort.current = null; setBusy('') }
  }
  async function recheckName(item: LearningDocument) {
    if (namingStatus(item) !== 'auto' || preparationJob.current) throw new Error('请在笔记生成完成后核对自动题名。')
    let result = item.title, failure = ''
    await nameExisting([item], new AbortController(), (_id, title, error) => {
      result = title
      failure = error || ''
    })
    if (failure) throw new Error(failure)
    return result
  }
  async function newBundleNote(folderId: string, title: string, intent: string) {
    if (busy || preparationJob.current) throw new Error('请先暂停当前生成，再新建笔记。')
    const directory = await confirmImportLocation(title)
    try {
      const sources = bundleMaterials(docsRef.current, collectionRef.current, folderId) as LearningDocument[]
      for (const [index, source] of sources.entries()) await ensureSourceMaterial(source, message => setBusy(`读取资料 ${index+1}/${sources.length} · ${source.title} · ${message}`))
    } finally { setBusy('') }
    const context = captureBundleContext(docsRef.current, collectionRef.current, folderId)
    const note = ensureNotebooks(createBundleNote(context, title, intent)) as LearningDocument
    const nextDocuments = orderLibraryDocuments([note, ...docsRef.current]) as LearningDocument[]
    let nextCollection = reconcileCollection(collectionRef.current, nextDocuments, knowledge) as Collection
    nextCollection = updateCollectionItem(nextCollection, note.id, { folderId, inTree: false }) as Collection
    await collectionWrites.current
    if (directory) { await storage.importDocument(note, undefined, directory); await storage.setPreference('collection', nextCollection) }
    else await storage.saveDocumentInCollection(note, nextCollection)
    collectionRef.current = nextCollection; setCollection(nextCollection)
    docsRef.current = nextDocuments; setDocuments(nextDocuments)
    openDocument(note.id)
  }
  async function organizeLibrary() {
    if (organizationJob.current) return
    if (!configRef.current.configured) { setModal('settings'); return }
    const input = organizationInput(docsRef.current, collectionRef.current)
    if (!input.documents.length) return
    const fingerprint = treeFingerprint(docsRef.current, collectionRef.current)
    const controller = new AbortController(); organizationJob.current = controller
    setOrganizing(true); setOrganizeError('')
    try {
      const data = await api('/api/organize', input, controller.signal)
      if (controller.signal.aborted) return
      if (fingerprint !== treeFingerprint(docsRef.current, collectionRef.current)) throw new Error('整理期间资料或分类发生变化，请重新整理；原学习树已保留。')
      const result = validateTree(input, data.result)
      await saveCollection({ ...collectionRef.current, tree: { ...result, version: 'study-tree-v1', fingerprint, generatedAt: Date.now(), model: data.model } })
      notify('学习树已整理，画像与笔记保持不变')
    } catch (error) { if ((error as Error).name !== 'AbortError') setOrganizeError((error as Error).message) }
    finally { organizationJob.current = null; setOrganizing(false) }
  }
  function switchDocument(id: string, chapterId?: string) {
    if (preparationJob.current && id === activeRef.current && !chapterId) {
      setView('reader'); setModal(null); setShowSidebar(false); return
    }
    if (busy) { notify('请先取消当前 AI 请求，再切换资料。'); return }
    if (!configReady) { notify('正在读取阅读设置，请稍后打开资料。'); return }
    if (docsRef.current.find(document => document.id === id)?.entryType === 'note') { openDocument(id, chapterId); return }
    if (configRef.current.startupMode === 'manual') {setReadingChoice({id,chapterId});setModal('choose-reader');return}
    openDocument(id,chapterId,configRef.current.startupMode)
  }
  async function ensureSourceMaterial(material: LearningDocument, progress: (message: string) => void = setBusy): Promise<LearningDocument> {
    if (material.sourceState !== 'deferred') return material
    progress('正在读取原文…')
    const next = ensureNotebooks(await hydrateMaterial(material, {
      read: async () => { const file = await storage.readFile(material.id); return file ? new File([file], material.filename) : undefined },
      parse: async (file: File) => (await import('./pdf')).importMaterial(file, material.intent, progress),
      save: async (document: LearningDocument) => storage.saveDocument(ensureNotebooks(document) as LearningDocument),
    })) as LearningDocument
    docsRef.current = docsRef.current.map(document => document.id === next.id ? next : document); setDocuments(docsRef.current)
    if (docRef.current?.id === next.id) docRef.current = next
    return next
  }
  async function openDocument(id: string, chapterId?: string, mode?: string, readSaved = false) {
    if (preparationJob.current) { notify('请先完成或暂停当前整理，再切换资料。'); return }
    let target = docsRef.current.find(document => document.id === id)
    if (!target) return
    try {
      await readerWrites.flush('navigation')
      const status = await storage.inspectDocument(id)
      if (status.missing.length || target.storageIssue) {
        const paths = status.missing.length ? status.missing : target.storageIssue!.missing
        const canRead = !!target.chapters.length && !paths.includes(status.notePath || '') && !target.storageIssue?.error
        if (!readSaved || !canRead) { setMissingDocument({ id, title: target.title, paths, canRead }); setModal(null); return }
        target = { ...target, storageIssue: { missing: paths, notePath: status.notePath!, sourcePath: status.sourcePath } }
      }
      if (!readSaved && target.sourceState === 'deferred') target = await ensureSourceMaterial(target)
    } catch (error) { notify((error as Error).message); return }
    finally { setBusy('') }
    // Older running servers have no startupMode field; keep their last edition
    // until upgraded. The current server explicitly defaults to adaptive.
    readerWrites.activate(id)
    const selected = !readSaved && !readerWrites.hasConflict(id) && mode && target.entryType !== 'note' ? selectNotebook(target,mode) as LearningDocument : target
    const chapter = selected.chapters.find(chapter => chapter.id === chapterId)
    const next = chapter ? commitNotebook({ ...selected, currentChapter: chapter.id, currentPage: chapter.sourcePages[0], readingAnchor: { chapterId: chapter.id, blockId: '', fraction: 0 } }) as LearningDocument : selected
    if (next !== target) {
      docsRef.current=docsRef.current.map(document=>document.id===id?next:document)
      setDocuments(docsRef.current)
      if (selected !== target) readerWrites.edit(next)
      else readerWrites.move(next)
    }
    docRef.current = next; activeRef.current = id; restoredDocument.current = ''
    if (readSaved) { docsRef.current = docsRef.current.map(document => document.id === id ? next : document); setDocuments(docsRef.current) }
    setActiveId(id); setView('reader'); setModal(null); setShowSidebar(false);setReadingChoice(null)
    if (collectionRef.current.items[id]?.status === 'imported') void saveCollection(updateCollectionItem(collectionRef.current, id, { status: 'studying' }) as Collection).catch(error => notify(error.message))
  }
  async function switchNotebook(id: string) {
    if (busy || preparationJob.current || !docRef.current) return
    await readerWrites.flush({id:docRef.current.id})
    const current = docRef.current
    const next = commitNotebook(upgradeMathDocument(upgradeNoteFormat(repairFormulaDocument(selectNotebook(current, id))))) as LearningDocument
    if (next === current) return
    cancelAnimationFrame(scrollFrame.current); clearSelection(); setPending(null); setError(''); setInstruction(''); setSourceOverride(null)
    editors.current.clear()
    restoredDocument.current = ''; setProgress(0); setChapterProgress(0)
    docRef.current = next
    setDocuments(items => items.map(d => d.id === next.id ? next : d))
    readerWrites.edit(next)
    await readerWrites.flush({id:next.id})
  }
  async function regenerateCurrentNotebook(intent: string, feedback: string) {
    if (docRef.current?.storageIssue) throw new Error('请恢复原文后重新打开，再重新生成笔记。')
    if (busy || preparationJob.current || !docRef.current) throw new Error('当前笔记正在处理，请完成或暂停后再试。')
    if (!configRef.current.configured) throw new Error('请先在设置中连接模型。')
    await readerWrites.flush({id:docRef.current.id})
    let next = reviseNotebook(docRef.current, { intent, feedback }) as LearningDocument
    if (next.entryType === 'note') next = { ...next, composition: { version: 1, planned: false } }
    await storage.saveDocument(next)
    clearSelection(); setPending(null); setError(''); restoredDocument.current = ''
    docRef.current = next
    setDocuments(items => items.map(d => d.id === next.id ? next : d))
    setModal(null)
  }
  function switchChapter(routeId: string) {
    const entry = projection?.route.find((item: { id: string }) => item.id === routeId)
    const id = entry?.target || routeId, blockId = entry?.blockId || ''
    const root = article.current
    const target = root && Array.from(root.querySelectorAll<HTMLElement>('[data-note-chapter]')).find(el => el.dataset.noteChapter === id)
    if (!root || !target) return
    const block = blockId && Array.from(target.querySelectorAll<HTMLElement>('[data-block-id]')).find(node => node.dataset.blockId === blockId)
    const offset = block ? Math.min(88, root.clientHeight * 0.18) - 1 : 32
    const top = Math.max(0, Math.min(root.scrollHeight - root.clientHeight, root.scrollTop + (block || target).getBoundingClientRect().top - root.getBoundingClientRect().top - offset))
    cancelAnimationFrame(scrollFrame.current)
    chapterNavigation.current = { id, top, blockId }
    setContext(initialContext); setSourceOverride(null); setChapterProgress(0)
    const chapter = docRef.current!.chapters.find(c => c.id === id)!
    const source = sourceAt(chapter, blockId, 0)
    setSourcePosition(source)
    mutate(d => ({ ...d, currentChapter: id, currentPage: source.page, readingAnchor: { chapterId: id, blockId, fraction: 0 } }), 'position')
    root.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
    scheduleReading()
    setShowSidebar(false)
  }
  function addNote(targetChapter = context.chapterId || docRef.current?.currentChapter) {
    if (docRef.current?.storageIssue) return
    const editor = doc && editors.current.get(notebookKey(doc, targetChapter))
    if (!editor || !doc || !chapter) return
    const { $from } = editor.state.selection
    let position = $from.depth ? $from.after(insertionDepth($from)) : editor.state.doc.content.size
    if (context.chapterId !== targetChapter && doc.readingAnchor?.chapterId === targetChapter) {
      editor.state.doc.forEach((node, offset) => { if (node.attrs.id === doc.readingAnchor?.blockId) position = offset + node.nodeSize })
    }
    mutate(d => snapshot(d, '添加小纸条之前'))
    editor.chain().focus().insertContentAt(position, withIds({ type: 'explanation', attrs: { title: '我的理解', sourcePages: [], origin: 'user' }, content: [paragraph('在这里写下你的理解或问题。')] })).run()
    notify('纸条已贴在当前段落后，可以直接编辑。')
  }
  function makeRequest(current: LearningDocument, requestedAction: EditRequest['action'], requestedScope: EditRequest['scope'], prompt: string, targetChapter?: string, settings = notebookSettings(current), background: LearnerProfile = knowledge): EditRequest {
    const target = current.chapters.find(c => c.id === (targetChapter || current.currentChapter))!
    const sources = target.overview && target.overview !== 'draft' ? target.overview.pages : undefined
    const chapters = sources && requestedAction !== 'generate' && requestedScope !== 'document'
      ? current.chapters.map(c => c !== target ? c : { ...c, sourceSpan: undefined, sourcePages: [...new Set([...c.sourcePages, ...sources])].sort((a,b) => a-b) })
      : current.chapters
    const selection = context.chapterId === target.id ? context : initialContext
    const readingBlock = current.readingAnchor?.chapterId === target.id ? current.readingAnchor.blockId : ''
    return { action: requestedAction, scope: requestedScope, instruction: prompt, revision: current.revision, notebookId: current.activeNotebookId, chapterId: target.id, anchorId: selection.anchorId || readingBlock || target.content.content?.[0]?.attrs?.id, selection: selection.text,
      learning: settings, documentId: current.id, ...(settings.mode === 'adaptive' ? { knowledge: learnerProfile(background) } : {}),
      bundleContext: current.entryType === 'note' ? undefined : current.preparation?.sourceContext,
      composition: current.entryType === 'note',
      taskPlan: current.composition?.plan,
      document: { title: current.naming?.originalTitle || current.title, intent: current.intent, chapters, pages: current.pages } }
  }
  async function requestEdit(override?: EditRequest['action'], prompt?: string, targetChapter?: string) {
    if (!doc || busy) return
    if (doc.storageIssue) { notify('当前只读查看已保存笔记。请恢复原文后重新打开，再进行编辑。'); return }
    if (!config.configured) { setModal('settings'); return }
    const selectedAction = override || action
    if (selectedAction === 'generate') return
    if (selectedAction === 'rewrite' && !context.text) { setError('先在正文中选中要改写的文字，再告诉 AI 你的想法。'); return }
    const submittedSelection = { ...context }
    const selectedChapter = selectedAction === 'explain' || selectedAction === 'rewrite' ? submittedSelection.chapterId : ''
    const destination = selectedChapter || targetChapter || doc.currentChapter
    const request = makeRequest(doc, selectedAction, selectedAction === 'style' ? scope === 'document' ? 'document' : 'chapter' : 'selection', prompt || instruction.trim() || defaultEditInstruction(notebookSettings(doc), selectedAction), destination)
    if (selectedChapter && !submittedSelection.anchorId) { setError('无法定位所选段落，请重新选择。'); return }
    clearSelection()
    setBusy('正在结合原文思考…'); setError(''); setPending(null)
    abort.current = new AbortController()
    const signal = abort.current.signal
    const session = generationSession((value: GenerationProgressValue) => setGenerationProgress({ key: notebookKey(doc), value }))
    let completed = false
    try {
      const data = await api('/api/edit', request, signal, session.observe)
      signal.throwIfAborted()
      if (!docRef.current || notebookKey(docRef.current) !== notebookKey(doc)) return
      setPending({ request, result: data.result, selection: submittedSelection, model: data.model })
      completed = true
    } catch (e) { if ((e as Error).name !== 'AbortError') setError((e as Error).message) }
    finally { session.finish(signal.aborted ? 'paused' : completed ? 'complete' : 'failed'); setBusy(''); abort.current = null }
  }
  function clearSelection() {
    const editor = doc && editors.current.get(notebookKey(doc, context.chapterId))
    if (editor && !editor.isDestroyed) {
      editor.chain().setMeta('reading-tree-clear-selection', true).setMeta('addToHistory', false).setTextSelection(editor.state.selection.to).run()
      const native = window.getSelection()
      if (native?.anchorNode && editor.view.dom.contains(native.anchorNode)) native.removeAllRanges()
    }
    setContext(initialContext)
  }
  function applyPending() {
    if (!pending || !doc) return
    try {
      if (doc.id !== pending.request.documentId || doc.activeNotebookId !== pending.request.notebookId || doc.revision !== pending.request.revision) throw new Error('笔记已在生成期间发生变化。为保留你的编辑，请重新发起修改。')
      const before = snapshot(doc, `${pending.request.action === 'explain' ? '添加 AI 纸条' : pending.request.action === 'rewrite' ? '选区改写' : pending.request.action === 'style' ? '风格调整' : '生成本章'}之前`)
      if (pending.request.action === 'rewrite') {
        const editor = editors.current.get(notebookKey(doc, pending.request.chapterId))
        if (!editor || !pending.selection) throw new Error('原选区已失效，请重新选中文字。')
        const { from, to, text } = pending.selection
        if (editor.state.doc.textBetween(from, to, '\n', mathText) !== text) throw new Error('原选区内容已变化，请重新选择。')
        mutate(() => before)
        editor.chain().focus().command(({ tr }) => {
          const marks = tr.doc.resolve(from).marks().map(mark => mark.toJSON())
          const nodes = resultRendering('rewrite', pending.result).inline.map((node: JSONContent) => editor.schema.nodeFromJSON(node.type === 'text' ? { ...node, marks: [...marks.filter(mark => !node.marks?.some(m => m.type === mark.type)), ...(node.marks || [])] } : node))
          tr.replaceWith(from, to, nodes); return true
        }).run()
      } else {
        const updated = applyResult(before, pending.request, pending.result, pending.selection?.paragraphId) as LearningDocument
        mutate(() => updated)
      }
      setPending(null); setInstruction(''); setContext(initialContext); notify('已写入学习笔记 · 可在修改记录中撤销')
    } catch (e) { setError((e as Error).message) }
  }
  async function generateRemaining(target?: LearningDocument, repairSections = false) {
    let current = target || docRef.current
    if (current?.storageIssue) return
    if (!current || busy || preparationJob.current || (!repairSections && current.preparation?.status === 'complete')) return
    if (!configRef.current.configured) { setModal('settings'); return }
    preparationJob.current = true; setPreparing(true)
    abort.current = new AbortController(); setError(''); setPending(null); setBusy(`正在生成${notebookLabel(current)}笔记…`)
    const signal = abort.current.signal
    const progressKey = notebookKey(current)
    const session = generationSession((value: GenerationProgressValue) => setGenerationProgress({ key: progressKey, value }))
    let outcome = 'failed'
    try {
      // Snapshot the membership before any asynchronous reads. Imports during
      // this run belong to the next task, never to this task's evidence.
      const members = docsRef.current
      const folders = collectionRef.current
      let sources = members
      await readerWrites.flush({id:current.id})
      if (repairSections) {
        signal.throwIfAborted()
        const latest = docRef.current
        if (!latest || notebookKey(latest) !== notebookKey(current)) return
        current = repairPaperNotebook(latest) as LearningDocument
        if (current === latest) return
        clearSelection()
        restoredDocument.current = ''
      }
      if (current.entryType !== 'note' && !current.preparation) {
        const folder = bundleForDocument(folders, current.id)
        if (folder) for (const source of bundleMaterials(members, folders, folder.id)) {
          signal.throwIfAborted()
          const ready = await ensureSourceMaterial(source as LearningDocument)
          if (ready !== source) sources = sources.map(d => d.id === ready.id ? ready : d)
        }
        signal.throwIfAborted()
      }
      const persist = async (updated: LearningDocument) => {
        if (!current || !docRef.current || notebookKey(docRef.current) !== notebookKey(current)) throw new Error('当前笔记已切换，生成已停止。')
        updated = commitNotebook(updated) as LearningDocument
        docRef.current = updated; docsRef.current = docsRef.current.map(d => d.id === updated.id ? updated : d); setDocuments(docsRef.current)
        await storage.saveDocument(updated)
      }
      if (current.entryType === 'note' && !current.composition?.planned) {
        // Persist the planning checkpoint first: failures cannot trigger an
        // automatic retry loop, and closing the app keeps the frozen sources.
        current = { ...current, preparation: { startedAt: Date.now(), ...current.preparation, planningId: current.preparation?.planningId || crypto.randomUUID(), status: 'running', completedIds: [], errors: {}, currentErrorIds: [], settings: notebookSettings(current), knowledge: current.preparation?.knowledge || learnerProfile(knowledge), templateRouting: 'pending' } }
        await persist(current)
        const before = current
        try {
          setBusy('正在按整理要求规划章节与资料覆盖…')
          const data = await api('/api/edit', bundlePlanRequest(before), signal, session.observe)
          signal.throwIfAborted()
          const latest = docRef.current!
          if (latest.revision !== before.revision || latest.intent !== before.intent) throw new Error('规划期间笔记发生编辑，请重新继续。')
          current = applyBundlePlan(latest, data.result) as LearningDocument
          editors.current.clear(); restoredDocument.current = ''; setProgress(0); setChapterProgress(0)
          await persist(current)
        } catch (failure) {
          const latest = docRef.current!
          await persist({ ...latest, preparation: { ...current.preparation!, status: signal.aborted ? 'paused' : 'partial', currentErrorIds: signal.aborted ? [] : ['__plan'], errors: signal.aborted ? {} : { __plan: (failure as Error).message.slice(0, 2000) } } })
          throw failure
        }
      }
      const result = await prepareDocument({ document: current, settings: notebookSettings(current), knowledge, reviewPolicy: 'on-anomaly',
        sourceContext: current.entryType === 'note' ? undefined : current.preparation ? current.preparation.sourceContext : contextForMaterial(current, sources, folders),
        selectTemplate: async (source: LearningDocument, requestSignal: AbortSignal) => {
          setBusy('正在根据资料内容与学习目标选择模板…')
          const library = await storage.readTemplates()
          const generationTrace = { documentId: source.id, notebookId: source.activeNotebookId, runId: source.preparation?.workflow?.id }
          const data = await api('/api/edit', { ...templateRoutingRequest(source, library), generationTrace }, requestSignal, session.observe)
          return selectedTemplate(library, data.result)
        },
        getLatest: () => docRef.current || current,
        save: persist, signal,
        onProgress: ({ chapter, done, total }: { chapter: { title: string }; done: number; total: number }) => { session.chapter({ title: chapter.title, done, total }); setBusy(`${notebookLabel(current)} · 已完成 ${done}/${total} · 正在生成与审查 ${chapter.title}`) },
        request: async (latest: LearningDocument, chapterId: string, settings: LearningSettings, background: LearnerProfile, requestSignal: AbortSignal, workflow: WorkflowReview) => {
          const request = { ...makeRequest(latest, 'generate', 'chapter', defaultGenerationInstruction(settings, latest.entryType === 'note'), chapterId, settings, background), workflow }
          return api('/api/edit', request, requestSignal, session.observe)
        },
      })
      const held = deferredSummary(result.preparation, result.chapters.length)
      outcome = result.preparation.status === 'complete' ? 'complete' : held ? 'partial' : 'failed'
      session.chapter({ title: result.title, done: result.preparation.completedIds.length, total: result.chapters.length })
      if (result.preparation.status === 'complete') {
        let saved = result, message = '笔记已保存。'
        // Naming is optional and begins only after the final notebook write.
        if (automaticNaming && configRef.current.noteNamingVersion === 1 && !signal.aborted && namingStatus(result) === 'new') {
          setBusy('笔记已保存，正在提炼标题并核对出处…')
          try {
            saved = await suggestName(result, signal, result.preparation.workflow?.id)
            message = `笔记已保存 · ${saved.title}`
          } catch {
            message = '笔记已保存，名称保持不变。可在设置的「笔记命名」中重试。'
          }
        }
        if (!signal.aborted && canMakeOverview(saved, true)) {
          try {
            if (await writeOverview(saved, signal, result.preparation.workflow?.id)) message = '全文与原文速览已保存。'
          } catch { /* Optional overview failure is recorded separately. Keep the notebook's save status. */ }
        }
        if (!signal.aborted) notify(message)
      }
      else if (!signal.aborted) notify(held || result.preparation.interruption?.message || (result.preparation.completedIds.length ? '已保存完成章节，未完成部分可继续生成。' : '尚未生成完成章节，请查看本次停止原因。'))
    } catch (e) { if ((e as Error).name !== 'AbortError') setError(`${(e as Error).message} 已完成章节已保留。`) }
    finally { session.finish(signal.aborted && outcome !== 'complete' ? 'paused' : outcome); setBusy(''); setPreparing(false); preparationJob.current = false; abort.current = null }
  }
  async function saveKnowledge(value: Knowledge) { setKnowledge(await storage.saveLearner(value, 'complete')) }
  async function resetKnowledge() {
    if (desktopBusy.current) throw new Error('请先完成或暂停正在进行的任务，再清除画像。')
    setKnowledge(await storage.resetLearner()); setOnboarding('profile'); setModal(null); setView('library')
  }
  async function finishReading() {
    if (!doc) return
    try { await saveCollection(updateCollectionItem(collectionRef.current, doc.id, { status: 'completed' }) as Collection); notify('已完成') }
    catch { setError('学习状态保存失败，请检查本机存储空间与写入权限后重试。') }
  }
  const cancelRequest = () => { abort.current?.abort(); notify('已取消。已保存的笔记不受影响。') }
  async function exportNotes(format: 'pdf' | 'markdown' | 'backup' = 'pdf') {
    if (!doc || exporting) return
    const name = `${doc.title} · ${format === 'backup' ? '全部笔记' : notebookLabel(doc)}`.replace(/[<>:"/\\|?*]/g, '_')
    setShowExport(false)
    if (format === 'pdf') {
      setExporting(true)
      try {
        const currentNotes = { title: doc.title, subtitle: doc.subtitle, intent: doc.intent, chapters: displayChapters, pages: doc.pages, entryType: doc.entryType }
        const articleWidth = Math.max(280, Math.min(1920, article.current?.querySelector('.learning-article')?.getBoundingClientRect().width || 920))
        const viewportWidth = Math.max(320, Math.min(7680, window.innerWidth))
        const response = await fetch('/api/export/pdf', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Reading-Tree-Token': configRef.current.token }, body: JSON.stringify({ document: currentNotes, figures:await sourceFigures(doc), fontSize, articleWidth, viewportWidth, theme }) })
        if (!response.ok) await readLocalJSON(response)
        const url = URL.createObjectURL(await response.blob())
        const link = document.createElement('a'); link.href = url; link.download = `${name}.pdf`; link.click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
        notify('长 PDF 已导出，保留正文排版、色彩和小纸条')
      } catch (e) { setError((e as Error).message) }
      finally { setExporting(false) }
      return
    }
    const backup = format === 'backup'
    download(`${name}.${backup ? 'json' : 'md'}`, backup ? JSON.stringify({ format: 'reading-tree-v1', document: commitNotebook(doc) }, null, 2) : markdown({ ...doc, chapters: displayChapters }), backup ? 'application/json' : undefined)
    notify(backup ? '笔记备份已导出（含原文文字，不含 PDF 文件）' : '已导出 Markdown，包含全部小纸条')
  }
  if (loading) return <div className="boot"><BrandMark size={40} /><span>打开你的阅读空间…</span></div>
  if (loadError) return <div className="boot"><h2>资料库暂时无法打开</h2><p>{loadError}</p><button className="primary" onClick={() => location.reload()}>重新打开</button></div>
  function helpAction(action: HelpAction) {
    if (action === 'library' || action === 'tree') { setModal(null); showLibrary(action) }
    else setModal(action)
  }
  const help = modal === 'help' && <HelpModal initialTopic={view === 'reader' ? 'reading' : 'start'} onClose={() => setModal(null)} onAction={onboarding ? undefined : helpAction} fileStorage={config.fileStorage} />
  if (onboarding) return <><Onboarding step={onboarding} knowledge={knowledge} config={config} configReady={configReady} theme={theme} onTheme={next => { setTheme(next); saveVisualTheme(next); void storage.setPreference('visual-theme', next) }} onHelp={() => setModal('help')} onBack={() => setOnboarding('profile')} api={api} onConfig={data => setConfig(previous => ({ ...previous, ...data }))} onBusy={setOnboardingBusy}
    onProfile={async profile => { setKnowledge(await storage.saveLearner({ ...knowledge, ...profile }, 'connection')); setOnboarding('connection') }}
    onFinish={async () => { setKnowledge(await storage.saveLearner(knowledge, 'complete')); setModal(null); setView('library'); setOnboarding(null) }} />{help}</>
  const emptyCount = doc ? remainingChapters(doc).length : 0
  const generationErrors = preparationErrors(doc?.preparation)
  const wordCount = doc?.chapters.reduce((total, c) => total + textOf(c.content).replace(/\s/g, '').length, 0) || 0
  const contextLabel = context.text ? `已选中 ${context.text.length} 字` : context.label ? `光标所在段落 · ${context.label.slice(0, 18)}…` : '在正文中选择一句话，或将光标放在一个段落'
  const conflictDocument = documents.find(d=>d.id===resolving)
  function reviewConflict(id:string) { setResolving(id); setModal('conflict') }
  async function finishConflict(id:string,copyId?:string) {
    await readerWrites.flush('navigation')
    // A full reload would discard other unresolved edits in this window.
    if (conflicts.some(other=>other!==id)) {
      const fresh:LearningDocument[]=[]
      for (const key of copyId?[id,copyId]:[id]) {
        const result=await storage.maintainWorkspace({action:'conflict-read',id:key,adopt:true})
        fresh.push(ensureNotebooks(result.document) as LearningDocument)
      }
      const next=orderLibraryDocuments([...fresh,...docsRef.current.filter(d=>!fresh.some(f=>f.id===d.id))]) as LearningDocument[]
      await saveCollection(reconcileCollection(collectionRef.current,next,knowledge) as Collection)
      docsRef.current=next;setDocuments(next)
      readerWrites.resolved(id)
      readerWrites.activate(activeRef.current)
      setModal(null);setView('library')
    } else {
      readerWrites.resolved(id)
      storage.reloadWorkspace()
    }
  }

  return <>
    <div className={`application-shell view-${view}`}>
    <AppNavigation view={view} canRead={!!doc} onNavigate={next => { if (next === 'reader') { if (view === 'reader') setModal(null); else if (doc) switchDocument(doc.id) } else showLibrary(next) }} onImport={() => { setImportFolderId(null); setModal('import') }} onProfile={() => setModal('knowledge')} onHelp={() => setModal('help')} onSettings={() => setModal('settings')} />
    {view !== 'reader' && <LibraryHome documents={documents} collection={collection} knowledge={knowledge} activeId={activeId} view={view} onView={showLibrary}
      conflictCount={conflicts.length} onResolve={()=>reviewConflict(conflicts[0])}
      sidebarOpen={showSidebar} onToggleSidebar={() => setShowSidebar(!showSidebar)} onCloseSidebar={() => setShowSidebar(false)} recoverableRemoval={config.fileStorage} sourceProgress={busy}
      filter={libraryFilter} onFilter={setLibraryFilter} onSave={saveCollection} onOpen={switchDocument} onImport={folderId => { setImportFolderId(folderId || null); setModal('import') }} onDiscover={config.fileStorage ? () => void showDiscovery() : undefined} onDelete={removeDocument} onDeleteMany={removeDocuments} onRename={renameDocument} onRecheckName={recheckName} onCreateNote={newBundleNote} onProfile={() => setModal('knowledge')}
      theme={theme} onTheme={next => { setTheme(next); saveVisualTheme(next); void storage.setPreference('visual-theme', next) }} organizing={organizing} organizeError={organizeError} onOrganize={() => void organizeLibrary()} onCancel={() => organizationJob.current?.abort()}
      configured={config.configured} onSettings={() => setModal('settings')} idealApi={body => api('/api/edit', body)} onIdealImport={importIdealSource} />}
    {view === 'reader' && doc && chapter && <div className={`workspace ${focused ? 'focus-mode' : ''} ${showSidebar ? 'sidebar-open' : ''}`}>
    <aside className="study-sidebar">
      <WorkspaceBrand onHome={() => showLibrary()} />
      <div className="document-meta"><span className="eyebrow">正在阅读</span><h1 title={doc.title}>{doc.title}</h1><p title={doc.subtitle}>{doc.subtitle}</p><button className="intent-pill" title={doc.intent} disabled={!!busy || preparing} onClick={() => setModal(canRegenerate ? 'regenerate' : 'intent')}><Leaf size={13} />{canRegenerate ? '调整并重新生成' : '我的学习目标'}<ChevronRight size={12} /></button>{(doc.sourceContext || doc.preparation?.sourceContext) && <button className="intent-pill" onClick={() => setModal('references')}><FileText size={13} />参考资料 · {(doc.sourceContext || doc.preparation?.sourceContext)!.sources.length} 份<ChevronRight size={12} /></button>}<LearningControls document={doc} locked={!!busy || preparing} onChange={id => { void switchNotebook(id).catch(e => setError(e.message)) }} /></div>
      <ReadingRoute document={projection ? { ...doc, chapters: projection.route } : doc} currentIndex={positionInRoute.index} progress={positionInRoute.progress} onNavigate={switchChapter} />
      <div className="sidebar-source"><SourceReader documents={documents} document={doc} position={sourcePosition} chapterTitle={chapter.title} onExpand={() => { setSourceOverride(null); setModal('source') }} /></div>
    </aside>
    <main className="main-workspace">
      <WorkspaceHeader className="workspace-header" theme={theme} onTheme={next => { setTheme(next); saveVisualTheme(next); void storage.setPreference('visual-theme', next) }} actions={<>
        <span className={`save-indicator ${saved.includes('失败') ? 'save-error' : ''}`} title={saveError}><span />{saved}</span>{conflicts.includes(doc.id) && <button className="quiet-button" onClick={() => reviewConflict(doc.id)}>处理保存冲突</button>}
        {config.fileStorage && <button className="quiet-button generation-log-button" title="查看并导出整次调用记录" aria-label="调用记录" onClick={() => { setShowExport(false); setModal('records') }}><Activity size={16} /><span>调用记录</span></button>}
        <button className="icon-button" title="修改记录" aria-label="修改记录" onClick={() => setModal('history')}><History size={16} /></button>
        <div className="export-wrap"><button className="quiet-button" title="导出笔记" aria-label="导出笔记" disabled={exporting} onClick={() => setShowExport(!showExport)}>{exporting ? <LoaderCircle size={15} className="spin" /> : <ArrowDownToLine size={15} />}<span>{exporting ? '导出中…' : '导出'}</span></button>{showExport && <div className="export-menu"><button onClick={() => void exportNotes()}>长 PDF · 保留排版与色彩</button><button onClick={() => void exportNotes('markdown')}>Markdown · 纯文本笔记</button><button onClick={() => void exportNotes('backup')}>JSON · 全部阅读方式备份</button></div>}</div>
      </>}>
        <button className="icon-button mobile-toggle" aria-label="展开章节导航" onClick={() => setShowSidebar(!showSidebar)}><PanelLeftOpen size={19} /></button><button className="icon-button focus-toggle" title={focused ? '退出专注模式' : '收起侧栏'} aria-label={focused ? '退出专注模式' : '收起侧栏'} onClick={() => setFocused(!focused)}>{focused ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}</button><button className="breadcrumb-home" onClick={() => showLibrary()}>资料库</button><ChevronRight size={12} /><span className="breadcrumb-current">{chapter.title}</span>
      </WorkspaceHeader>
      <div className="reading-progress"><div style={{ width: `${progress}%` }} /></div>
      <ReadingToolbar editor={editors.current.get(notebookKey(doc, chapter.id))} readOnly={readOnly} onReadOnly={() => setReadOnly(!readOnly)} onFontSize={() => { const next = fontSize >= 21 ? 16 : fontSize + 1; setFontSize(next); void storage.setPreference('font-size', next) }} />
      <section className="article-scroll" ref={article} onScroll={scheduleReading}
        onWheel={interruptChapterNavigation} onTouchStart={interruptChapterNavigation} onPointerDown={interruptChapterNavigation}
        onKeyDown={event => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) interruptChapterNavigation() }}>
        {missingNumbers.length > 0 && <div className="preparation-banner chapter-number-warning" role="status">
          <div className="preparation-heading"><span>章节编号不连续，缺少第 {missingNumbers.join('、')} 章</span></div>
          <p>未能从原文确认这些章节的起止位置。相邻正文已保留，请对照原文核查。</p>
        </div>}
        {gaps && !preparing && <div className="preparation-banner">
          <div className="preparation-heading"><span>原文第 {gaps.missing.join('、')} 章被合并到了前一章</span></div>
          <p>修复会重新生成第 {gaps.affected.join('、')} 章{emptyCount ? '，并继续未完成的章节' : ''}。其余已完成章节不变。修复前的正文和小纸条会保存在修改记录中。</p>
          <button className="secondary" disabled={!!busy || !!pending} onClick={() => void generateRemaining(undefined,true)}>{config.configured ? '修复章节并生成' : '连接模型后修复章节'}</button>
        </div>}
        {(emptyCount > 0 || preparing) && <div className="preparation-banner" role="status">
          <div className="preparation-heading"><span>{preparing ? <LoaderCircle className="spin" size={18} /> : <Sprout size={20} />} 生成{notebookLabel(doc)}笔记</span><small>{doc.chapters.length - emptyCount} / {doc.chapters.length} 章</small></div>
          <p>{preparing ? busy : deferredSummary(doc.preparation, doc.chapters.length) || doc.preparation?.interruption?.message || (doc.preparation ? '这份笔记尚未生成完。继续时只处理未完成章节。' : doc.readingPolicy === 'manual' ? '原件已保存。这份资料不会自动生成笔记；可在此开始，也可以只作为联合资料包的来源。' : '首次选择时生成全文，逐章保存。之后切换直接打开已保存的笔记。')}</p>
          <progress aria-label="全文整理进度" max={doc.chapters.length} value={doc.chapters.length - emptyCount} />
          {!preparing && <button className="secondary" disabled={!!busy} onClick={() => void generateRemaining()}>{config.configured ? doc.preparation ? '继续未完成部分' : '生成这份笔记' : '连接模型，生成笔记'}</button>}
          {!preparing && generationErrors.current.length > 0 && <details className="current-generation-errors"><summary>本轮 {generationErrors.current.length} 个问题 · 查看原因</summary>{generationErrors.current.map(([id, message]) => <p key={id}><b>{id === '__plan' ? '整理规划' : id === '__template' ? '模板选择' : doc.chapters.find(c => c.id === id)?.title}</b> · {message}</p>)}</details>}
          {!preparing && generationErrors.previous.length > 0 && <details className="previous-generation-errors"><summary>此前错误记录 · {generationErrors.previous.length} 条</summary><p>这些是之前保存的记录，不表示本轮又出现了相同错误。章节完成后会移除对应记录。</p>{generationErrors.previous.map(([id, message]) => <p key={id}><b>{doc.chapters.find(c => c.id === id)?.title || id}</b> · {message}</p>)}</details>}
        </div>}
        {!!doc.sourceWarnings?.length && <details className="source-import-notice"><summary>资料读取说明</summary>{doc.sourceWarnings.map(message=><p key={message}>{message}</p>)}</details>}
        <ContinuousNotes document={projection ? { ...doc, chapters: projection.chapters } : doc} fontSize={fontSize} readOnly={readOnly || preparing || !!doc.storageIssue}
          onMakeOverview={!busy && !pending && !readOnly && canMakeOverview(doc) ? () => void makeOverview() : undefined}
          onCopyOverview={chapter => void copyPaperOverview(doc, chapter)}
          highlight={context.text && !busy && !pending ? { chapterId: context.chapterId, from: context.from, to: context.to } : undefined}
          onChange={(id, content) => changeContent(id, content, notebookKey(doc))} onSelection={(id, selection) => { if (docRef.current && notebookKey(docRef.current) === notebookKey(doc)) selectInChapter(id, selection) }}
          onReady={(id, editor) => { editors.current.set(notebookKey(doc, id), editor); setEditorEpoch(n => n + 1) }}
          onAddNote={addNote} onFinish={() => void finishReading()} finished={collection.items[doc.id]?.status === 'completed'}
          onSource={id => { setSourceOverride(doc.chapters.find(c => c.id === id)!.sourcePages[0]); setModal('source') }} />
      </section>
      <div className="composer-dock">
        {generationProgress?.key === notebookKey(doc) && <GenerationProgress key={generationProgress.value.startedAt} value={generationProgress.value} onDismiss={() => setGenerationProgress(current => current === generationProgress ? null : current)} />}
        {context.text && !pending && !busy && <div className="selection-bar"><span>“{context.text.slice(0, 42)}{context.text.length > 42 ? '…' : ''}”</span><button onClick={() => { setAction('explain'); void requestEdit('explain', defaultEditInstruction(notebookSettings(doc), 'explain')) }}><LightbulbIcon /> 人话讲解</button><button onClick={() => { setAction('rewrite'); promptInput.current?.focus() }}>改写这句</button><button aria-label="清除选区" onClick={clearSelection}><X size={13} /></button></div>}
        {pending && <div className="suggestion-panel"><div className="suggestion-heading"><span><Sparkles size={15} /> {pending.request.action === 'explain' ? '一张新的讲解纸条' : pending.request.action === 'generate' ? '本章笔记已整理' : '修改建议已就绪'}</span><button aria-label="放弃建议" onClick={() => setPending(null)}><X size={16} /></button></div><p className="suggestion-summary">{doc.chapters.find(c => c.id === pending.request.chapterId)?.title} · {pending.result.summary}</p><div className="suggestion-preview">{pending.result.title && <strong>{pending.result.title}</strong>}<Suspense fallback={<span>...</span>}><NotePreview action={pending.request.action} result={pending.result} /></Suspense></div><div className="suggestion-footer"><span>{pending.request.action === 'generate' && doc.chapters.find(c => c.id === pending.request.chapterId)?.status === 'ready' ? '应用后替换本章 · 原版本会保留' : pending.request.action === 'explain' ? '将插入所选段落之后' : '修改可通过历史记录恢复'}</span><button className="quiet-button" onClick={() => setPending(null)}>放弃</button><button className="primary" onClick={applyPending}><Check size={14} /> 写入笔记</button></div></div>}
        <div className={`ai-composer ${busy ? 'is-busy' : ''}`}>
          <div className="composer-top"><div className="composer-context"><Sparkles size={14} /><span>{busy || (action === 'style' ? scope === 'document' ? '调整整份资料的笔记风格' : '调整当前章节的笔记风格' : contextLabel)}</span></div><div className="composer-mode"><select aria-label="AI 编辑模式" value={action} disabled={!!busy} onChange={e => { setAction(e.target.value as EditRequest['action']); setError('') }}><option value="explain">添加讲解纸条</option><option value="rewrite">改写选中文字</option><option value="style">调整笔记风格</option></select>{action === 'style' && <select aria-label="修改范围" value={scope === 'document' ? 'document' : 'chapter'} onChange={e => setScope(e.target.value as EditRequest['scope'])}><option value="chapter">当前章节</option><option value="document">整份资料</option></select>}</div></div>
          <div className="composer-input-row"><textarea ref={promptInput} aria-label="向 AI 提出编辑诉求" placeholder={action === 'explain' ? '这里没懂？让 AI 换个角度讲讲…' : action === 'style' ? '比如：用更直观的语言讲解，保留公式和我的补充…' : action === 'rewrite' ? '想怎么改这句话？' : '告诉 AI 你希望这章如何整理…'} rows={1} value={instruction} disabled={!!busy} onChange={e => setInstruction(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void requestEdit() } }} />{busy ? <button className="send-button cancel" title="取消生成" aria-label="取消生成" onClick={cancelRequest}><X size={17} /></button> : <button className="send-button" title="交给 AI（Enter）" aria-label="发送 AI 编辑请求" onClick={() => void requestEdit()}><ArrowUp size={18} /></button>}</div>
          <div className="composer-bottom"><div>{busy ? <><LoaderCircle size={12} className="spin" /> {preparing ? '逐章保存 · 已完成章节不会重复生成' : '完成后预览，确认后写入正文'}</> : <><span className="context-dot" /> 已带上原文与当前笔记 <span className="composer-shortcut">↵ 发送 · Shift ↵ 换行</span></>}</div><button onClick={() => addNote()} disabled={readOnly || preparing || !!doc.storageIssue}><Plus size={12} /> 手写纸条</button></div>
        </div>
        {error && <div className="request-error" role="alert"><span>{error}</span><button aria-label="关闭错误提示" onClick={() => setError('')}><X size={14} /></button></div>}
        <div className="workspace-footnote"><span>{wordCount.toLocaleString()} 字 · {noteCount} 张小纸条</span><span>{doc.storageIssue ? '只读查看已保存笔记 · 原文待恢复' : doc.demo ? '示例内容用于体验，未调用模型' : config.fileStorage ? '学习笔记自动保存于本机资料目录' : '学习笔记自动保存于当前浏览器'}{emptyCount > 0 && !doc.storageIssue && <button onClick={() => void generateRemaining()} disabled={!!busy}>继续生成 ({emptyCount})</button>}</span></div>
      </div>
    </main>
    {showSidebar && <button className="mobile-shade" aria-label="收起章节导航" onClick={() => setShowSidebar(false)} />}
    </div>}
    </div>
    {toast && <div className="toast" role="status"><Check size={15} />{toast}</div>}
    {modal === 'knowledge' && <KnowledgeModal knowledge={knowledge} onSave={saveKnowledge} onReset={resetKnowledge} onClose={() => setModal(null)} />}
    {(modal === 'settings'||modal==='startup-settings'||modal==='storage-settings'||modal==='naming-settings') && <SettingsModal key={modal}
      naming={{ documents, automatic: automaticNaming, run: nameExisting, saveAutomatic: async enabled => { await storage.setPreference('automatic-note-naming', enabled); setAutomaticNaming(enabled) } }}
      initialSection={modal==='naming-settings'?'naming':modal==='storage-settings'?'storage':modal==='startup-settings'?'startup':'model'} config={config} onClose={() => setModal(null)} onCourseStyle={() => setModal('course-style')} onDiscover={() => void showDiscovery()} onMaintenance={() => void showMaintenance()} api={api} onSave={data => { setConfig(previous=>({ ...previous, ...data })) }} />}
    {modal === 'discover' && <DiscoverNotesModal onClose={() => setModal(null)} onAdded={refreshDiscovered} />}
    {modal === 'maintenance' && <MaintenanceModal onClose={() => setModal(null)} />}
    {modal === 'records' && doc && <GenerationRecordsModal id={doc.id} onClose={() => setModal(null)} />}
    {modal === 'conflict' && conflictDocument && <ConflictModal document={conflictDocument} onClose={() => setModal(null)} onResolved={finishConflict} />}
    {modal === 'course-style' && <CourseStyleModal configured={config.configured} api={api} onClose={() => setModal(null)} onModel={() => setModal('settings')} onStartup={()=>setModal('startup-settings')} onStorage={()=>setModal('storage-settings')} onNaming={()=>setModal('naming-settings')} />}
    {modal==='choose-reader'&&readingChoice&&<Modal title="选择这次的阅读方式" subtitle={documents.find(d=>d.id===readingChoice.id)?.title} onClose={()=>{setReadingChoice(null);setModal(null)}}><div className="startup-choice">{(['translation','adaptive'] as const).map(mode=><button key={mode} onClick={()=>openDocument(readingChoice.id,readingChoice.chapterId,mode)}><strong>{mode==='translation'?'纯翻译':'适应性讲解'}</strong><span>{notebookStatus(documents.find(d=>d.id===readingChoice.id)?.notebooks?.[mode])} · {mode==='translation'?'忠实保留原文':'按画像与目标展开讲解'}</span></button>)}<p>已有笔记直接打开；未生成的版本会在选定后整理。两份笔记分别保存。</p></div></Modal>}
    {modal === 'import' && <ImportModal onBusy={(value, stop) => {
      if (value) backgroundImport.current = preparationJob.current
      importStop.current=stop||null; setImporting(value)
    }} onClose={() => setModal(null)} onComplete={count => {
      setModal(null)
      if (!backgroundImport.current) setView('library')
      notify(`已保存 ${count} 份资料，未调用模型生成笔记`)
    }} onImport={async (material, file, directory, relativePath) => {
      const keepReader = backgroundImport.current || preparationJob.current
      if (busy && !keepReader) throw new Error('请先完成当前编辑，再导入其他资料。')
      material = ensureNotebooks(upgradeMathDocument(upgradeNoteFormat(repairFormulaDocument(normalizeLearningIntent(material))))) as LearningDocument
      if (keepReader && docsRef.current.some(d => d.id === material.id)) throw new Error('同一份资料正在使用，无法在整理期间覆盖。')
      if (!keepReader) await readerWrites.flush()
      const merge = () => orderLibraryDocuments([material, ...docsRef.current.filter(document => document.id !== material.id)]) as LearningDocument[]
      let nextCollection = reconcileCollection(collectionRef.current, merge(), knowledge) as Collection
      const targetFolder = nextCollection.folders.find(folder => folder.id === importFolderId)
      nextCollection = placeImportedMaterial(nextCollection, material.id, relativePath, targetFolder?.id || null) as Collection
      await storage.importDocument(material, file, directory)
      await saveCollection(nextCollection)
      setLibraryFilter({ folder: targetFolder?.id || 'all', status: 'all', query: '' })
      // A chapter may have committed during either write. Merge into the
      // latest library and leave the generating notebook mounted.
      docsRef.current = merge(); setDocuments(docsRef.current)
      if (keepReader) return
      setActiveId(material.id); setView('library')
      activeRef.current = material.id; docRef.current = material
    }} />}
    {modal === 'source' && doc && chapter && <Modal title="回到原文" subtitle={doc.filename} onClose={() => setModal(null)} wide><div className="source-modal-content"><SourceReader documents={documents} document={doc} position={sourceOverride === null ? sourcePosition : { page: sourceOverride, fraction: 0, quote: '', approximate: false }} chapterTitle={chapter.title} expanded /></div></Modal>}
    {modal === 'reference-source' && referenceSource && <Modal title={referenceSource.title} subtitle="保存的参考原文" onClose={() => setModal('references')} wide><div className="source-modal-content"><SourceReader document={referenceSource} position={{ page: 1, fraction: 0, quote: '', approximate: false }} expanded /></div></Modal>}
    {modal === 'references' && doc && <Modal title="这份笔记的参考资料" subtitle={(doc.sourceContext || doc.preparation?.sourceContext)?.folderName} onClose={() => setModal(null)}><div className="reference-inventory"><p>保存于 {new Date((doc.sourceContext || doc.preparation?.sourceContext)!.capturedAt).toLocaleDateString('zh-CN')}。来源文字随笔记保留；文件夹的后续变化不会自动改写已有笔记。</p>{(doc.sourceContext || doc.preparation?.sourceContext)!.sources.map(source => <button key={source.id} onClick={() => { const original = documents.find(document => document.id === source.id); setReferenceSource({ ...doc, id: source.id, title: source.title, pages: source.pages, entryType: undefined, kind: original?.kind || 'text', library: original?.library, demo: original?.demo, filename: original?.filename || source.title }); setModal('reference-source') }}><FileText size={18} /><span>{source.title}<small>{source.path} · {source.pages.length} 页{!documents.some(document => document.id === source.id) && ' · 原资料已移除，仍保留文字来源'}</small></span></button>)}</div></Modal>}
    {modal === 'intent' && doc && <IntentModal intent={doc.intent} onClose={() => setModal(null)} onSave={intent => { mutate(d => ({ ...d, intent, intentSource: 'user', revision: d.revision + 1 })); setModal(null); notify('学习目标已更新，将用于后续生成、讲解和编辑') }} />}
    {modal === 'regenerate' && doc && <RegenerateModal intent={doc.intent} label={notebookLabel(doc)} configured={config.configured} onClose={() => setModal(null)} onSettings={() => setModal('settings')} onSubmit={regenerateCurrentNotebook} />}
    {modal === 'history' && doc && <Modal title="笔记的生长记录" subtitle={`${notebookLabel(doc)} · 保留最近 20 次修改前的版本，恢复仅影响当前笔记。`} onClose={() => setModal(null)}><div className="version-list">{config.fileStorage && <button className="secondary" onClick={() => setModal('records')}>查看生成来源与调用记录</button>}{doc.versions.length ? doc.versions.map(version => <div className="version-item" key={version.id}><History size={18} /><div><strong>{version.label}</strong><span>{new Date(version.time).toLocaleString('zh-CN')}</span></div><button className="secondary" disabled={!!busy} onClick={() => { mutate(d => restoreNotebookVersion(snapshot(d, '恢复历史版本之前'), version.chapters) as LearningDocument); setPending(null); setModal(null); notify('已恢复历史笔记，之后的版本仍保留在记录中') }}>恢复</button></div>) : <div className="modal-empty"><History size={28} /><p>还没有 AI 修改记录</p><span>直接编辑正文时，可用 Ctrl / ⌘ + Z 撤销。<br />AI 修改之前会自动保存版本。</span></div>}</div></Modal>}
    {missingDocument && <Modal title="找不到文件" subtitle={missingDocument.title} onClose={() => setMissingDocument(null)}><div className="confirmation-content"><p>文件可能已被移动或删除。可恢复到原位置，或通过“识别已有笔记”关联移动后的目录。</p>{missingDocument.paths.map(path => <p className="missing-file-path" key={path}>{path}</p>)}{missingDocument.canRead && <SourceRepair id={missingDocument.id} />}<p className="field-help">移除记录不会删除仍然存在的资料或笔记文件。</p><div className="modal-actions"><button className="secondary" onClick={() => setMissingDocument(null)}>保留记录</button>{missingDocument.canRead && <button className="secondary" onClick={() => { void openDocument(missingDocument.id, undefined, undefined, true); setMissingDocument(null) }}>只读打开笔记</button>}<button className="primary" onClick={() => void removeDocument(missingDocument.id, true).then(() => setMissingDocument(null)).catch(error => notify(error.message))}>移除失效记录</button></div></div></Modal>}
    {importLocation && <Modal title="确认保存位置" subtitle={importLocation.title} onClose={() => { importLocation.resolve(null); setImportLocation(null) }}><div className="settings-form"><StorageLocation value={importLocation.directory} onChange={directory => setImportLocation(current => current ? { ...current, directory } : null)} /><div className="modal-actions"><button className="secondary" onClick={() => { importLocation.resolve(null); setImportLocation(null) }}>取消</button><button className="primary" disabled={!importLocation.directory.trim()} onClick={() => { importLocation.resolve(importLocation.directory); setImportLocation(null) }}>确认保存位置</button></div></div></Modal>}
    {help}
  </>
}

function LightbulbIcon() { return <Sparkles size={13} /> }

function IntentModal({ intent, onClose, onSave }: { intent: string; onClose: () => void; onSave: (intent: string) => void }) {
  const [value, setValue] = useState(intent)
  return <Modal title="带着目标去阅读" subtitle="说明想得到的成果：读懂原理、逐题解答或整理复习讲义。" explicitCancel onClose={onClose}><div className="intent-form"><label>我的学习目标<textarea aria-label="我的学习目标" autoFocus value={value} rows={6} onChange={e => setValue(e.target.value)} maxLength={4000} /></label><p className="field-help">目标用于首次生成。纯翻译保留完整原文，目标仅用于术语与语境判断。</p><div className="modal-actions"><button className="secondary" onClick={onClose}>取消</button><button className="primary" disabled={!value.trim()} onClick={() => onSave(value.trim())}>保存学习目标</button></div></div></Modal>
}

