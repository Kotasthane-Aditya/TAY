package co.tay.app.di

import co.tay.app.data.repository.*
import co.tay.app.domain.repository.*
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent

@Module
@InstallIn(SingletonComponent::class)
abstract class RepositoryModule {
    @Binds abstract fun auth(impl: AuthRepositoryImpl): AuthRepository
    @Binds abstract fun tasks(impl: TaskRepositoryImpl): TaskRepository
    @Binds abstract fun expenses(impl: ExpenseRepositoryImpl): ExpenseRepository
    @Binds abstract fun extensions(impl: ExtensionRepositoryImpl): ExtensionRepository
    @Binds abstract fun ai(impl: AiRepositoryImpl): AiRepository
    @Binds abstract fun dashboard(impl: DashboardRepositoryImpl): DashboardRepository
    @Binds abstract fun org(impl: OrgRepositoryImpl): OrgRepository
    @Binds abstract fun celebrations(impl: CelebrationRepositoryImpl): CelebrationRepository
    @Binds abstract fun hierarchy(impl: HierarchyRepositoryImpl): HierarchyRepository
    @Binds abstract fun notifications(impl: NotificationRepositoryImpl): NotificationRepository
    @Binds abstract fun lookups(impl: LookupRepositoryImpl): LookupRepository
    @Binds abstract fun sync(impl: SyncRepositoryImpl): SyncRepository
}
