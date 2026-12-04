package co.tay.app.di

import android.content.Context
import androidx.room.Room
import co.tay.app.data.local.TayDatabase
import co.tay.app.data.local.TayMigrations
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object DatabaseModule {
    @Provides @Singleton
    fun database(@ApplicationContext context: Context): TayDatabase =
        Room.databaseBuilder(context, TayDatabase::class.java, "tay.db").addMigrations(*TayMigrations.ALL).build()

    @Provides fun taskDao(db: TayDatabase) = db.taskDao()
    @Provides fun expenseDao(db: TayDatabase) = db.expenseDao()
    @Provides fun outboxDao(db: TayDatabase) = db.outboxDao()
    @Provides fun draftDao(db: TayDatabase) = db.draftDao()
    @Provides fun kvDao(db: TayDatabase) = db.kvDao()
}
