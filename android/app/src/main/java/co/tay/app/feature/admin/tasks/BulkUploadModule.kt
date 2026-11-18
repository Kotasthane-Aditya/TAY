package co.tay.app.feature.admin.tasks

import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent

/** Feature-private binding for the bulk-upload document reader. */
@Module
@InstallIn(SingletonComponent::class)
abstract class BulkUploadModule {
    @Binds abstract fun documentSource(impl: ContentResolverDocumentSource): DocumentSource
}
