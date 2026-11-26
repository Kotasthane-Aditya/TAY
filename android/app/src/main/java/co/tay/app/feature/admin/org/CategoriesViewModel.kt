package co.tay.app.feature.admin.org

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.common.Loadable
import co.tay.app.core.common.dataOrNull
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.CategoryType
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.OrgRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import co.tay.app.core.i18n.tr

data class CategoryEditor(
    val target: Category?,
    val form: CategoryForm,
    val errors: Map<String, String> = emptyMap(),
    val saving: Boolean = false,
) { val isNew: Boolean get() = target == null }

/** Delete confirmation. [conflict] is set after the server refused (409: the category has tasks) and offers "Deactivate instead". */
data class CategoryDelete(val category: Category, val conflict: String? = null, val busy: Boolean = false)

data class CategoriesUiState(
    val load: Loadable<List<Category>> = Loadable.Loading,
    val tab: CategoryType = CategoryType.Department,
    val editor: CategoryEditor? = null,
    val deleting: CategoryDelete? = null,
    val togglingId: String? = null,
) {
    val categories: List<Category>? get() = load.dataOrNull
    val visible: List<Category> get() = categories?.let { CategoryRules.sorted(it, tab) }.orEmpty()
    val counts: Map<CategoryType, Int> get() = CategoryRules.counts(categories.orEmpty())
}

@HiltViewModel
class CategoriesViewModel @Inject constructor(
    private val org: OrgRepository,
    private val lookup: LookupRepository,
    private val messenger: AppMessenger,
) : ViewModel() {
    private val _state = MutableStateFlow(CategoriesUiState())
    val state: StateFlow<CategoriesUiState> = _state.asStateFlow()

    init { refresh() }

    fun refresh() {
        _state.update { s -> s.copy(load = s.categories?.let { Loadable.Content(it, refreshing = true) } ?: Loadable.Loading) }
        viewModelScope.launch {
            when (val r = org.categories()) {
                is AppResult.Success -> _state.update { it.copy(load = Loadable.Content(r.value)) }
                is AppResult.Failure -> {
                    val hadData = _state.value.categories != null
                    _state.update { s -> s.copy(load = s.categories?.let { Loadable.Content(it) } ?: Loadable.Failed(r.error)) }
                    if (hadData) messenger.error(r.error)
                }
            }
        }
    }

    private fun after() {
        refresh()
        viewModelScope.launch { lookup.load(true) }
    }

    fun selectTab(t: CategoryType) = _state.update { it.copy(tab = t) }

    // ---- editor
    fun openNew(randomColor: String = CategoryRules.SWATCHES.random()) =
        _state.update { it.copy(editor = CategoryEditor(null, CategoryRules.initialForm(null, it.tab, randomColor))) }

    fun openEdit(c: Category) = _state.update { it.copy(editor = CategoryEditor(c, CategoryRules.initialForm(c, c.type))) }
    fun closeEditor() = _state.update { it.copy(editor = null) }

    private fun edit(field: String?, f: (CategoryForm) -> CategoryForm) = _state.update { s ->
        val e = s.editor ?: return@update s
        s.copy(editor = e.copy(form = f(e.form), errors = if (field != null) e.errors - field else e.errors))
    }

    fun onName(v: String) = edit("name") { f -> f.copy(name = v, prefix = if (f.prefixTouched) f.prefix else CategoryRules.suggestPrefix(v)) }
    fun onType(t: CategoryType) = edit(null) { it.copy(type = t) }
    fun onPrefix(v: String) = edit("prefix") { it.copy(prefix = CategoryRules.normalizePrefix(v), prefixTouched = true) }
    fun onColor(v: String) = edit("color") { it.copy(color = Hex.normalize(v)) }
    fun onReset(v: String) = edit("nextSequence") { it.copy(reset = v.filter(Char::isDigit).take(7)) }

    fun save() {
        val e = _state.value.editor ?: return
        if (e.saving) return
        val errors = CategoryRules.validate(e.form)
        if (errors.isNotEmpty()) { _state.update { it.copy(editor = e.copy(errors = errors)) }; return }
        _state.update { it.copy(editor = e.copy(saving = true, errors = emptyMap())) }
        viewModelScope.launch {
            val result = if (e.target == null) org.createCategory(CategoryRules.createRequest(e.form)) else org.updateCategory(e.target.id, CategoryRules.updatePatch(e.form))
            when (result) {
                is AppResult.Success -> {
                    val saved = result.value
                    messenger.success(if (e.isNew) tr("Category created") else tr("Category updated"), tr("Next task: {number}", "number" to CategoryRules.fmtNumber(saved.prefix, saved.nextSequence)))
                    _state.update { it.copy(editor = null, tab = saved.type) }
                    after()
                }
                is AppResult.Failure -> {
                    _state.update { s -> s.copy(editor = s.editor?.copy(saving = false, errors = result.error.fields)) }
                    messenger.error(tr("Could not save category"), result.error.message)
                }
            }
        }
    }

    // ---- activate / deactivate (archive)
    fun setActive(c: Category, active: Boolean) {
        if (_state.value.togglingId != null) return
        _state.update { it.copy(togglingId = c.id) }
        viewModelScope.launch {
            when (val r = org.updateCategory(c.id, CategoryRules.activePatch(active))) {
                is AppResult.Success -> {
                    messenger.success(if (active) tr("{name} activated", "name" to c.name) else tr("{name} deactivated", "name" to c.name), if (active) null else tr("Existing tasks keep their numbers; it is hidden when creating new tasks."))
                    after()
                }
                is AppResult.Failure -> messenger.error(tr("Could not update category"), r.error.message)
            }
            _state.update { it.copy(togglingId = null) }
        }
    }

    // ---- delete
    fun askDelete(c: Category) = _state.update { it.copy(deleting = CategoryDelete(c)) }
    fun cancelDelete() = _state.update { it.copy(deleting = null) }

    fun confirmDelete() {
        val d = _state.value.deleting ?: return
        if (d.busy) return
        if (d.conflict != null) {
            // "Deactivate instead"
            _state.update { it.copy(deleting = null) }
            setActive(d.category, false)
            return
        }
        _state.update { it.copy(deleting = d.copy(busy = true)) }
        viewModelScope.launch {
            when (val r = org.deleteCategory(d.category.id)) {
                is AppResult.Success -> {
                    messenger.success(tr("{name} deleted", "name" to d.category.name))
                    _state.update { it.copy(deleting = null) }
                    after()
                }
                is AppResult.Failure -> {
                    if (r.error.kind == ErrorKind.Duplicate || r.error.status == 409) {
                        _state.update { it.copy(deleting = d.copy(busy = false, conflict = CategoryRules.deleteConflictMessage(r.error.message))) }
                    } else {
                        _state.update { it.copy(deleting = d.copy(busy = false)) }
                        messenger.error(tr("Could not delete category"), r.error.message)
                    }
                }
            }
        }
    }
}
